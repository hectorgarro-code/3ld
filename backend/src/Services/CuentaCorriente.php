<?php

declare(strict_types=1);

namespace App\Services;

use DomainException;
use PDO;
use PDOException;
use Throwable;

final class CuentaCorriente
{
    public const MEDIOS = ['efectivo', 'transferencia', 'tarjeta', 'mercado_pago', 'otro'];

    private static ?\WeakMap $schemas = null;

    public function __construct(private PDO $db) {}

    public function disponible(): bool
    {
        self::$schemas ??= new \WeakMap();
        if (isset(self::$schemas[$this->db])) return self::$schemas[$this->db];
        try {
            $this->db->query('SELECT cliente_id FROM cc_aperturas LIMIT 0');
            return self::$schemas[$this->db] = true;
        } catch (PDOException $error) {
            if ($error->getCode() !== '42S02') throw $error;
            return self::$schemas[$this->db] = false;
        }
    }

    public function instalar(): void
    {
        if ($this->disponible()) return;
        $this->db->exec("CREATE TABLE IF NOT EXISTS cc_cobros (
            id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, cliente_id INT UNSIGNED NOT NULL,
            clave CHAR(36) NOT NULL, importe BIGINT UNSIGNED NOT NULL, medio VARCHAR(30) NOT NULL,
            fecha DATE NOT NULL, referencia VARCHAR(250), usuario_id INT UNSIGNED,
            creado DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, revertido DATETIME NULL,
            revertido_por INT UNSIGNED, motivo_reversion VARCHAR(250),
            UNIQUE KEY cc_cobro_clave (cliente_id, clave)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        $this->db->exec("CREATE TABLE IF NOT EXISTS cc_imputaciones (
            id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, cobro_id BIGINT UNSIGNED NOT NULL,
            item_id INT UNSIGNED NOT NULL, pedido_id INT UNSIGNED NOT NULL, importe BIGINT UNSIGNED NOT NULL,
            creado DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            INDEX cc_imputacion_item (item_id), INDEX cc_imputacion_pedido (pedido_id),
            FOREIGN KEY (cobro_id) REFERENCES cc_cobros(id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        $this->db->exec("CREATE TABLE IF NOT EXISTS cc_saldos_iniciales (
            item_id INT UNSIGNED PRIMARY KEY, pedido_id INT UNSIGNED NOT NULL,
            importe_original BIGINT UNSIGNED NOT NULL, pagado_previo BIGINT UNSIGNED NOT NULL,
            INDEX cc_saldos_pedido (pedido_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        $this->db->exec("CREATE TABLE IF NOT EXISTS cc_entregas (
            item_id INT UNSIGNED PRIMARY KEY, fecha DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        // La apertura se crea al final y funciona como indicador de que el esquema está listo.
        $this->db->exec("CREATE TABLE IF NOT EXISTS cc_aperturas (
            cliente_id INT UNSIGNED PRIMARY KEY, usuario_id INT UNSIGNED,
            creado DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        self::$schemas[$this->db] = true;
    }

    public function activa(int $clienteId): bool
    {
        if (!$this->disponible()) return false;
        $stmt = $this->db->prepare('SELECT 1 FROM cc_aperturas WHERE cliente_id = ?');
        $stmt->execute([$clienteId]);
        return (bool) $stmt->fetchColumn();
    }

    public function bloquearCliente(int $clienteId): void
    {
        $stmt = $this->db->prepare('SELECT id FROM clientes WHERE id = ? FOR UPDATE');
        $stmt->execute([$clienteId]);
        if (!$stmt->fetchColumn()) throw new DomainException('El cliente no existe.');
    }

    private function operar(int $clienteId, callable $action): mixed
    {
        $this->db->beginTransaction();
        try {
            $this->bloquearCliente($clienteId);
            $result = $action();
            $this->db->commit();
            return $result;
        } catch (Throwable $error) {
            $this->db->rollBack();
            throw $error;
        }
    }

    public static function importeLineaSql(string $item): string
    {
        return "GREATEST(0, COALESCE(ROUND({$item}.subtotal * (1 - COALESCE(p.descuento_pct, 0) / 100)
            * (1 + COALESCE(p.impuesto_pct, 0) / 100) * 100), 0))";
    }

    private static function imputacionesSql(string $item): string
    {
        return "COALESCE((SELECT SUM(a.importe) FROM cc_imputaciones a JOIN cc_cobros c ON c.id = a.cobro_id
            WHERE a.item_id = {$item}.id AND c.revertido IS NULL), 0)";
    }

    public function aplicadoLineaSql(string $item): string
    {
        if (!$this->disponible()) return '0';
        return "COALESCE((SELECT s.pagado_previo FROM cc_saldos_iniciales s WHERE s.item_id = {$item}.id), 0)
            + " . self::imputacionesSql($item);
    }

    public function lineas(?int $clienteId, bool $lock = false, array $pedidos = []): array
    {
        $params = $clienteId === null ? [] : [$clienteId];
        $filtro = $clienteId === null
            ? 'EXISTS (SELECT 1 FROM cc_aperturas apertura WHERE apertura.cliente_id = p.cliente_id)'
            : 'p.cliente_id = ?';
        if ($clienteId === null && $pedidos) {
            $filtro = "({$filtro} OR EXISTS (SELECT 1 FROM cc_imputaciones ip
                JOIN cc_cobros cp ON cp.id = ip.cobro_id WHERE ip.pedido_id = p.id AND cp.revertido IS NULL))";
        }
        if ($pedidos) {
            $filtro .= ' AND p.id IN (' . implode(',', array_fill(0, count($pedidos), '?')) . ')';
            $params = array_merge($params, $pedidos);
        }
        $importe = self::importeLineaSql('i');
        $imputaciones = self::imputacionesSql('i');
        $stmt = $this->db->prepare("SELECT i.id, i.pedido_id, p.numero_pedido, i.estado,
            COALESCE(NULLIF(i.descripcion, ''), producto.nombre, 'Artículo') AS descripcion,
            COALESCE(e.fecha, p.fecha_entrega_real, p.created_at) AS fecha, p.created_at AS fecha_pedido,
            {$importe} AS importe,
            COALESCE(s.pagado_previo, 0) + {$imputaciones} AS aplicado
            FROM pedido_items i JOIN pedidos p ON p.id = i.pedido_id
            LEFT JOIN productos producto ON producto.id = i.producto_id
            LEFT JOIN cc_entregas e ON e.item_id = i.id
            LEFT JOIN cc_saldos_iniciales s ON s.item_id = i.id
            WHERE {$filtro} AND p.estado NOT IN ('anulado','cancelado')
              AND i.estado IN ('aprobado','en_produccion','terminado','entregado','cobrado')
              AND COALESCE(p.mercadopago_status, '') <> 'approved'
            ORDER BY fecha, p.id, i.id" . ($lock ? ' FOR UPDATE' : ''));
        $stmt->execute($params);
        $rows = [];
        foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
            $row['id'] = (int) $row['id'];
            $row['pedido_id'] = (int) $row['pedido_id'];
            $row['importe'] = max(0, (int) $row['importe']);
            $row['aplicado'] = $row['estado'] === 'cobrado' ? $row['importe'] : (int) $row['aplicado'];
            $row['saldo'] = max(0, $row['importe'] - $row['aplicado']);
            $rows[$row['id']] = $row;
        }
        return $rows;
    }

    public function registrarEntrega(int $itemId): void
    {
        $this->db->prepare('INSERT IGNORE INTO cc_entregas (item_id) VALUES (?)')->execute([$itemId]);
    }

    public function borrarEntrega(int $itemId): void
    {
        $this->db->prepare('DELETE FROM cc_entregas WHERE item_id = ?')->execute([$itemId]);
    }

    public function proteger(int $pedido, ?int $item = null): void
    {
        if (!$this->disponible()) return;
        $id = $item ?? $pedido;
        $campo = $item === null ? 'pedido_id' : 'item_id';
        $consulta = $this->db->prepare("SELECT
            EXISTS (SELECT 1 FROM cc_imputaciones a JOIN cc_cobros c ON c.id = a.cobro_id
                WHERE a.{$campo} = ? AND c.revertido IS NULL)
            OR EXISTS (SELECT 1 FROM cc_saldos_iniciales s WHERE s.{$campo} = ? AND s.pagado_previo > 0)
            OR EXISTS (SELECT 1 FROM pedido_items i JOIN pedidos p ON p.id = i.pedido_id
                JOIN cc_aperturas a ON a.cliente_id = p.cliente_id
                WHERE i." . ($item === null ? 'pedido_id' : 'id') . " = ? AND i.estado = 'cobrado'
                    AND COALESCE(p.mercadopago_status, '') <> 'approved')");
        $consulta->execute([$id, $id, $id]);
        if ($consulta->fetchColumn()) {
            throw new DomainException('Hay un cobro o ajuste inicial asociado. Revisá la cuenta corriente antes de modificar el importe, anular o eliminar esta venta.');
        }
    }

    public function resumen(int $clienteId): array
    {
        $lineas = $this->lineas($clienteId);
        $stmt = $this->db->prepare("SELECT c.*, c.importe - COALESCE((SELECT SUM(i.importe)
            FROM cc_imputaciones i WHERE i.cobro_id = c.id), 0) AS sin_imputar
            FROM cc_cobros c WHERE c.cliente_id = ? ORDER BY c.fecha DESC, c.id DESC");
        $stmt->execute([$clienteId]);
        $cobros = $stmt->fetchAll(PDO::FETCH_ASSOC);
        $imputaciones = $this->db->prepare("SELECT a.cobro_id, a.pedido_id, a.item_id, a.importe, p.numero_pedido FROM cc_imputaciones a
            JOIN cc_cobros c ON c.id = a.cobro_id LEFT JOIN pedidos p ON p.id = a.pedido_id
            WHERE c.cliente_id = ? ORDER BY a.id");
        $imputaciones->execute([$clienteId]);
        $porCobro = [];
        foreach ($imputaciones->fetchAll(PDO::FETCH_ASSOC) as $a) $porCobro[$a['cobro_id']][] = $a;
        $aFavor = 0;
        foreach ($cobros as &$cobro) {
            $cobro['imputaciones'] = $porCobro[$cobro['id']] ?? [];
            if (!$cobro['revertido']) $aFavor += (int) $cobro['sin_imputar'];
        }
        unset($cobro);
        $entregado = $porEntregar = 0;
        foreach ($lineas as $linea) {
            if ($linea['estado'] === 'entregado') $entregado += $linea['saldo'];
            else $porEntregar += $linea['saldo'];
        }
        $ventas = $this->db->prepare("SELECT COALESCE(SUM(ROUND(p.total * 100)), 0) FROM pedidos p
            WHERE p.cliente_id = ? AND p.estado IN ('aprobado','en_produccion','terminado','entregado','cobrado')");
        $ventas->execute([$clienteId]);
        $pendiente = $this->db->prepare("SELECT COALESCE(SUM(ROUND(i.subtotal * (1 - COALESCE(p.descuento_pct, 0) / 100)
                * (1 + COALESCE(p.impuesto_pct, 0) / 100) * 100)), 0)
            FROM pedido_items i JOIN pedidos p ON p.id = i.pedido_id
            WHERE p.cliente_id = ? AND p.estado NOT IN ('anulado','cancelado')
              AND i.estado IN ('aprobado','en_produccion','terminado')");
        $pendiente->execute([$clienteId]);
        return ['ventas_total' => (int) $ventas->fetchColumn(), 'total_por_entregar' => (int) $pendiente->fetchColumn(),
            'activa' => $this->activa($clienteId), 'lineas' => array_values($lineas), 'cobros' => $cobros,
            'saldo_entregado' => $entregado, 'saldo_por_entregar' => $porEntregar, 'a_favor' => $aFavor];
    }

    public function abrir(int $clienteId, array $saldos, ?int $usuario): void
    {
        $this->operar($clienteId, function () use ($clienteId, $saldos, $usuario) {
            if ($this->activa($clienteId)) throw new DomainException('La cuenta corriente ya está activa.');
            $actual = array_filter($this->lineas($clienteId, true), fn($item) => $item['estado'] === 'entregado' && $item['saldo'] > 0);
            if (count($actual) !== count($saldos)) throw new DomainException('Cambió el listado de entregas. Revisá los saldos antes de confirmar.');
            $save = $this->db->prepare('INSERT INTO cc_saldos_iniciales (item_id, pedido_id, importe_original, pagado_previo) VALUES (?, ?, ?, ?)');
            foreach ($actual as $id => $item) {
                $row = $saldos[$id] ?? null;
                if (!is_array($row) || ($row['original'] ?? null) !== $item['saldo'] || !is_int($row['saldo'] ?? null)
                    || $row['saldo'] < 0 || $row['saldo'] > $item['saldo']) {
                    throw new DomainException('Hay un saldo inválido o una entrega cambió. Volvé a revisar el corte.');
                }
                $save->execute([$id, $item['pedido_id'], $item['saldo'], $item['saldo'] - $row['saldo']]);
            }
            $this->guardarApertura($clienteId, $usuario);
        });
    }

    private function guardarApertura(int $clienteId, ?int $usuario): void
    {
        $this->db->prepare('INSERT INTO cc_aperturas (cliente_id, usuario_id) VALUES (?, ?)')->execute([$clienteId, $usuario]);
    }

    public static function repartir(array $lineas, int $importe, array $directas, bool $automatico): array
    {
        $aplicaciones = [];
        foreach ($directas as $id => $monto) {
            if (!is_int($monto) || $monto <= 0 || $monto > $importe || $monto > ($lineas[$id]['saldo'] ?? 0)) {
                throw new DomainException('La imputación supera el saldo de la línea o el importe del cobro.');
            }
            $aplicaciones[$id] = $monto;
            $lineas[$id]['saldo'] -= $monto;
            $importe -= $monto;
        }
        if ($automatico) {
            foreach ($lineas as $id => $linea) {
                if ($importe === 0) break;
                if ($linea['estado'] !== 'entregado' || $linea['saldo'] <= 0) continue;
                $aplicado = min($importe, $linea['saldo']);
                $aplicaciones[$id] = ($aplicaciones[$id] ?? 0) + $aplicado;
                $importe -= $aplicado;
            }
        }
        return ['aplicaciones' => $aplicaciones, 'a_favor' => $importe];
    }

    public function cobrar(int $clienteId, array $body, ?int $usuario): array
    {
        $clave = $body['clave'] ?? '';
        $importe = $body['importe'] ?? 0;
        $medio = $body['medio'] ?? '';
        $fecha = $body['fecha'] ?? '';
        $directas = $body['directas'] ?? [];
        $automatico = ($body['automatico'] ?? false) === true;
        if (!is_string($clave) || !preg_match('/^[a-f0-9-]{36}$/i', $clave) || !is_int($importe) || $importe <= 0 || $importe > 999999999999
            || !in_array($medio, self::MEDIOS, true)
            || !is_string($fecha) || !preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $fecha, $parts)
            || !checkdate((int) $parts[2], (int) $parts[3], (int) $parts[1]) || !is_array($directas)) {
            throw new DomainException('Revisá el importe, la fecha y el medio de cobro.');
        }
        $referencia = trim((string) ($body['referencia'] ?? ''));
        if (mb_strlen($referencia) > 250) throw new DomainException('La referencia admite hasta 250 caracteres.');
        $preview = ($body['preview'] ?? false) === true;
        $usarSaldosActuales = ($body['usar_saldos_actuales'] ?? false) === true;
        $procesar = function () use ($clienteId, $clave, $importe, $medio, $fecha, $referencia, $directas, $automatico, $body, $usuario, $preview, $usarSaldosActuales) {
            if (!$preview) {
                $stmt = $this->db->prepare('SELECT id FROM cc_cobros WHERE cliente_id = ? AND clave = ?');
                $stmt->execute([$clienteId, $clave]);
                if ($existente = $stmt->fetchColumn()) return ['id' => (int) $existente];
            }
            $apertura = !$this->activa($clienteId);
            if ($apertura && !$usarSaldosActuales) throw new DomainException('Primero confirmá el saldo inicial del cliente.');
            $lineas = $this->lineas($clienteId, !$preview);
            $credito = $body['credito'] ?? 0;
            if (!is_int($credito) || $credito < 0 || $credito > 999999999999 ||
                ($credito && ($apertura || $automatico || !in_array($medio, ['efectivo', 'transferencia'], true)))) {
                throw new DomainException('Revisá el saldo a favor y el medio de pago de la diferencia.');
            }
            $resultado = self::repartir($lineas, $importe + $credito, $directas, $automatico);
            $dineroNuevo = $resultado['aplicaciones'];
            $asignaciones = [];
            if ($credito) {
                if ($resultado['a_favor'] !== 0 || count($directas) > 500) {
                    throw new DomainException('Distribuí el total del pago combinado entre los artículos.');
                }
                $pendiente = $credito;
                $conSaldo = [];
                foreach ($directas as $id => $monto) {
                    if (!$pendiente) break;
                    $parte = min($pendiente, $monto);
                    $conSaldo[$id] = $parte;
                    $pendiente -= $parte;
                    $dineroNuevo[$id] -= $parte;
                    if (!$dineroNuevo[$id]) unset($dineroNuevo[$id]);
                }
                $creditos = $this->creditosDisponibles($clienteId);
                if (array_sum(array_column($creditos, 'saldo')) < $credito) {
                    throw new DomainException('El saldo a favor disponible es insuficiente.');
                }
                [$asignaciones, , $resto] = self::distribuirCredito($creditos, $conSaldo);
                $resultado['a_favor'] = $resto;
                $resultado['credito'] = $credito;
                $resultado['ingreso'] = $importe;
            }
            $version = [$clave, $importe, $medio, $fecha, $referencia, $resultado];
            if ($credito) {
                $version[] = [$clienteId, $asignaciones, array_intersect_key($lineas, $directas)];
            }
            if ($usarSaldosActuales) {
                $version[] = $apertura ? array_map(static fn($linea) => [$linea['estado'], $linea['saldo']], $lineas) : null;
            }
            $firma = hash('sha256', json_encode($version, JSON_THROW_ON_ERROR));
            if ($preview) return $resultado + ['confirmacion' => $firma, 'orden_imputacion' => array_keys($resultado['aplicaciones'])];
            if (($body['confirmacion'] ?? '') !== $firma) throw new DomainException('Cambió el reparto. Volvé a revisar la vista previa.');
            if ($apertura) $this->guardarApertura($clienteId, $usuario);
            $this->db->prepare('INSERT INTO cc_cobros (cliente_id, clave, importe, medio, fecha, referencia, usuario_id) VALUES (?, ?, ?, ?, ?, ?, ?)')
                ->execute([$clienteId, $clave, $importe, $medio, $fecha, $referencia, $usuario]);
            $id = (int) $this->db->lastInsertId();
            foreach ($asignaciones as $origen => $partes) {
                $this->guardarImputaciones((int) $origen, $partes, $lineas);
            }
            $this->guardarImputaciones($id, $dineroNuevo, $lineas);
            return ['id' => $id];
        };
        return $preview ? $procesar() : $this->operar($clienteId, $procesar);
    }

    public function pedidoDeCobro(int $cliente, string $clave): ?int
    {
        $stmt = $this->db->prepare('SELECT i.pedido_id FROM cc_cobros c JOIN cc_imputaciones i ON i.cobro_id = c.id
            WHERE c.cliente_id = ? AND c.clave = ? LIMIT 1');
        $stmt->execute([$cliente, $clave]);
        $pedido = $stmt->fetchColumn();
        return $pedido === false ? null : (int) $pedido;
    }

    public function registrarCobroPos(int $cliente, int $pedido, array $cobro, ?int $usuario): void
    {
        $lineas = $this->lineas($cliente, true, [$pedido]);
        $imputaciones = array_filter(array_column($lineas, 'saldo', 'id'));
        $importe = array_sum($imputaciones);
        if ($importe <= 0 || $importe !== $cobro['importe']) {
            throw new DomainException('El total cambió. Revisá los precios y descuentos antes de cobrar.');
        }
        $stmt = $this->db->prepare('INSERT INTO cc_cobros (cliente_id, clave, importe, medio, fecha, referencia, usuario_id)
            VALUES (?, ?, ?, ?, CURRENT_DATE, ?, ?)');
        $stmt->execute([$cliente, $cobro['clave'], $importe, $cobro['medio'], 'Venta POS', $usuario]);
        $this->guardarImputaciones((int) $this->db->lastInsertId(), $imputaciones, $lineas);
        $this->db->prepare('UPDATE pedidos SET total = ? WHERE id = ?')->execute([$importe / 100, $pedido]);
    }

    private function guardarImputaciones(int $cobro, array $aplicaciones, array $lineas): void
    {
        $stmt = $this->db->prepare('INSERT INTO cc_imputaciones (cobro_id, item_id, pedido_id, importe) VALUES (?, ?, ?, ?)');
        foreach ($aplicaciones as $item => $monto) $stmt->execute([$cobro, $item, $lineas[$item]['pedido_id'], $monto]);
    }

    private function creditosDisponibles(int $clienteId): array
    {
        $stmt = $this->db->prepare("SELECT c.id, c.importe - COALESCE((SELECT SUM(i.importe)
            FROM cc_imputaciones i WHERE i.cobro_id = c.id), 0) AS saldo
            FROM cc_cobros c WHERE c.cliente_id = ? AND c.revertido IS NULL
            HAVING saldo > 0 ORDER BY c.fecha, c.id");
        $stmt->execute([$clienteId]);
        return $stmt->fetchAll(PDO::FETCH_ASSOC);
    }

    // Cada parte conserva el cobro de origen, empezando por el crédito más antiguo.
    private static function distribuirCredito(array $creditos, array $objetivos): array
    {
        $asignaciones = $detalle = [];
        $resto = array_sum(array_column($creditos, 'saldo'));
        foreach ($creditos as $credito) {
            $saldo = (int) $credito['saldo'];
            foreach ($objetivos as $id => $objetivo) {
                if (!$saldo) break;
                if (!$objetivo) continue;
                $parte = min($objetivo, $saldo);
                $objetivos[$id] -= $parte;
                $saldo -= $parte;
                $resto -= $parte;
                $asignaciones[$credito['id']][$id] = $parte;
                $detalle[$id] = ($detalle[$id] ?? 0) + $parte;
            }
        }
        return [$asignaciones, $detalle, $resto];
    }

    public function anticipar(int $clienteId, array $body): array
    {
        $preview = ($body['preview'] ?? false) === true;
        $items = $body['items'] ?? null;
        if ($items !== null && (!is_array($items) || count($items) > 500)) {
            throw new DomainException('La selección de artículos no es válida.');
        }
        foreach ($items ?? [] as $id) if (!is_int($id) || $id <= 0) throw new DomainException('Hay un artículo inválido.');
        $procesar = function () use ($clienteId, $items, $body, $preview) {
            if (!$this->activa($clienteId)) throw new DomainException('La cuenta corriente todavía no está activa.');
            $creditos = $this->creditosDisponibles($clienteId);
            $lineas = $this->lineas($clienteId, !$preview);
            $pendientes = array_filter($lineas, static fn($linea) =>
                $linea['saldo'] > 0 && in_array($linea['estado'], ['aprobado','en_produccion','terminado'], true));
            uasort($pendientes, static fn($a, $b) =>
                [$a['fecha_pedido'], $a['pedido_id'], $a['id']] <=> [$b['fecha_pedido'], $b['pedido_id'], $b['id']]);
            foreach ($items ?? [] as $id) if (!isset($pendientes[$id])) {
                throw new DomainException('Cambió el saldo o el estado de un artículo. Revisá la selección.');
            }
            $destinos = array_filter($lineas, static fn($linea) => $linea['saldo'] > 0 && $linea['estado'] === 'entregado')
                + ($items === null ? $pendientes : array_intersect_key($pendientes, array_flip($items)));
            $disponible = array_sum(array_column($creditos, 'saldo'));
            if (array_key_exists('directas', $body)) {
                $directas = $body['directas'];
                if ($items !== null || !is_array($directas) || !$directas || count($directas) > 500) {
                    throw new DomainException('Revisá los artículos elegidos para aplicar el saldo.');
                }
                self::repartir($lineas, $disponible, $directas, false);
                $destinos = array_intersect_key($lineas, $directas);
                foreach ($directas as $id => $monto) {
                    $destinos[$id]['saldo_original'] = $lineas[$id]['saldo'];
                    $destinos[$id]['saldo'] = $monto;
                }
            }
            $objetivos = array_map(static fn($linea) => $linea['saldo'], $destinos);
            [$asignaciones, $detalle, $resto] = self::distribuirCredito($creditos, $objetivos);
            if (!$asignaciones) throw new DomainException('No hay saldo a favor disponible para aplicar a los artículos seleccionados.');
            $firma = hash('sha256', json_encode([$clienteId, $asignaciones, $destinos, $disponible], JSON_THROW_ON_ERROR));
            if ($preview) return ['aplicaciones' => $detalle, 'orden_imputacion' => array_keys($detalle),
                'aplicado' => $disponible - $resto, 'a_favor' => $resto, 'confirmacion' => $firma];
            if (($body['confirmacion'] ?? '') !== $firma) throw new DomainException('Cambió el reparto. Volvé a revisar la vista previa.');
            foreach ($asignaciones as $cobro => $aplicaciones) $this->guardarImputaciones((int) $cobro, $aplicaciones, $lineas);
            return ['aplicado' => $disponible - $resto, 'a_favor' => $resto];
        };
        return $preview ? $procesar() : $this->operar($clienteId, $procesar);
    }

    public function aplicarCredito(int $clienteId): void
    {
        if (!$this->activa($clienteId)) return;
        $aplicar = function () use ($clienteId) {
            $creditos = $this->creditosDisponibles($clienteId);
            if (!$creditos) return;
            $lineas = $this->lineas($clienteId, true);
            foreach ($creditos as $cobro) {
                $reparto = self::repartir($lineas, (int) $cobro['saldo'], [], true);
                $this->guardarImputaciones((int) $cobro['id'], $reparto['aplicaciones'], $lineas);
                foreach ($reparto['aplicaciones'] as $id => $importe) $lineas[$id]['saldo'] -= $importe;
            }
        };
        if ($this->db->inTransaction()) {
            $this->bloquearCliente($clienteId);
            $aplicar();
        } else {
            $this->operar($clienteId, $aplicar);
        }
    }

    public function revertir(int $clienteId, int $cobroId, string $motivo, ?int $usuario): void
    {
        $motivo = trim($motivo);
        if ($motivo === '' || mb_strlen($motivo) > 250) throw new DomainException('Indicá un motivo de reversión de hasta 250 caracteres.');
        $this->operar($clienteId, function () use ($clienteId, $cobroId, $motivo, $usuario) {
            $stmt = $this->db->prepare('UPDATE cc_cobros SET revertido = CURRENT_TIMESTAMP, motivo_reversion = ?, revertido_por = ? WHERE cliente_id = ? AND id = ? AND revertido IS NULL');
            $stmt->execute([$motivo, $usuario, $clienteId, $cobroId]);
            if (!$stmt->rowCount()) throw new DomainException('El cobro no existe o ya fue revertido.');
        });
    }
}
