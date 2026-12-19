<?php

declare(strict_types=1);

namespace App\Repositories;

use App\Services\PedidosTienda;
use App\Services\StockVenta;
use App\Services\CuentaCorriente;
use Throwable;
use PDO;
use Exception;

class PedidoRepository
{
    private PDO $db;

    public function __construct(PDO $db)
    {
        $this->db = $db;
    }

    /**
     * Serialize financial mutations against collections and opening balances.
     */
    private function enCuenta(int $id, bool $esItem, callable $cambiar): mixed
    {
        $cuenta = new CuentaCorriente($this->db);
        $propia = !$this->db->inTransaction();
        $sql = $esItem ? 'SELECT p.cliente_id FROM pedidos p JOIN pedido_items i ON i.pedido_id = p.id WHERE i.id = ?'
            : 'SELECT cliente_id FROM pedidos WHERE id = ?';
        $consulta = $this->db->prepare($sql);
        $consulta->execute([$id]);
        $cliente = (int) $consulta->fetchColumn();
        if ($propia) $this->db->beginTransaction();
        try {
            if ($cliente > 0) $cuenta->bloquearCliente($cliente);
            $consulta->execute([$id]);
            if ((int) $consulta->fetchColumn() !== $cliente) {
                throw new \DomainException('El pedido cambiÃ³. VolvÃ© a cargarlo.');
            }
            $resultado = $cambiar($cuenta, $cliente);
            if ($propia) $this->db->commit();
            return $resultado;
        } catch (Throwable $error) {
            if ($propia) $this->db->rollBack();
            throw $error;
        }
    }

    private function estadosDeCobro(array &$pedidos, bool $sonItems = false): void
    {
        $cuenta = new CuentaCorriente($this->db);
        if (!$pedidos || !$cuenta->disponible()) return;
        $ids = array_unique(array_column($pedidos, $sonItems ? 'pedido_id' : 'id'));
        $porItem = $cuenta->lineas(null, false, $ids);
        $porPedido = [];
        foreach ($porItem as $linea) {
            $id = $linea['pedido_id'];
            $porPedido[$id]['saldo'] = ($porPedido[$id]['saldo'] ?? 0) + $linea['saldo'];
            $porPedido[$id]['aplicado'] = ($porPedido[$id]['aplicado'] ?? 0) + $linea['aplicado'];
        }
        foreach ($pedidos as &$pedido) {
            $linea = ($sonItems ? $porItem : $porPedido)[$pedido['id']] ?? null;
            if ($linea === null) continue;
            $pedido['cobranza'] = [
                'saldo' => $linea['saldo'],
                'estado' => $linea['saldo'] === 0 ? 'cobrado' : ($linea['aplicado'] > 0 ? 'parcial' : 'pendiente'),
            ];
        }
        unset($pedido);
    }

    public function recalcularTotales(int $pedidoId): void
    {
        $stmt = $this->db->prepare(
            "SELECT COALESCE(SUM(subtotal), 0) AS subtotal FROM pedido_items WHERE pedido_id = ?"
        );
        $stmt->execute([$pedidoId]);
        $subtotal = (float) $stmt->fetchColumn();

        $pStmt = $this->db->prepare("SELECT descuento_pct, impuesto_pct FROM pedidos WHERE id = ?");
        $pStmt->execute([$pedidoId]);
        $pedido = $pStmt->fetch();

        $descuento = $subtotal * (($pedido['descuento_pct'] ?? 0) / 100);
        $base      = $subtotal - $descuento;
        $impuesto  = $base * (($pedido['impuesto_pct'] ?? 0) / 100);
        $total     = $base + $impuesto;

        $this->db->prepare(
            "UPDATE pedidos SET subtotal = ?, total = ?, updated_at = NOW() WHERE id = ?"
        )->execute([$subtotal, $total, $pedidoId]);
    }

    public function sincronizarEstadoPedido(int $pedidoId, ?int $usuarioId = null): void
    {
        $stmt = $this->db->prepare("SELECT estado FROM pedido_items WHERE pedido_id = ?");
        $stmt->execute([$pedidoId]);
        $items = $stmt->fetchAll(PDO::FETCH_COLUMN);

        if (empty($items)) return;

        $hierarchy = [
            'presupuesto' => 0,
            'aprobado' => 1,
            'en_produccion' => 2,
            'terminado' => 3,
            'entregado' => 4,
            'cobrado' => 5,
        ];

        $activeItems = array_filter($items, function($e) { return $e !== 'anulado'; });

        if (empty($activeItems)) {
            $nuevoEstado = 'anulado';
        } else {
            $minScore = 999;
            $nuevoEstado = 'presupuesto';
            foreach ($activeItems as $e) {
                $score = $hierarchy[$e] ?? 0;
                if ($score < $minScore) {
                    $minScore = $score;
                    $nuevoEstado = $e;
                }
            }
        }

        $stmt = $this->db->prepare("SELECT estado, cliente_id, total FROM pedidos WHERE id = ?");
        $stmt->execute([$pedidoId]);
        $pedidoActual = $stmt->fetch();
        $estadoActual = $pedidoActual['estado'] ?? 'presupuesto';

        if ($estadoActual !== $nuevoEstado) {
            $this->db->prepare(
                "UPDATE pedidos SET estado = ?, updated_at = NOW() WHERE id = ?"
            )->execute([$nuevoEstado, $pedidoId]);

            $this->db->prepare(
                "INSERT INTO pedido_historial
                    (pedido_id, estado_anterior, estado_nuevo, nota, usuario_id, created_at)
                 VALUES (?, ?, ?, 'Calculado automÃ¡ticamente desde Ã­tems', ?, NOW())"
            )->execute([
                $pedidoId,
                $estadoActual,
                $nuevoEstado,
                $usuarioId
            ]);
            
            if ($nuevoEstado === 'entregado' && $estadoActual !== 'entregado') {
                $this->db->prepare(
                    "UPDATE clientes SET
                        total_compras     = total_compras + ?,
                        cantidad_pedidos  = cantidad_pedidos + 1,
                        updated_at        = NOW()
                     WHERE id = ?"
                )->execute([$pedidoActual['total'], $pedidoActual['cliente_id']]);
            }
        }
    }

    public function generarNumeroPedido(): string
    {
        $stmt = $this->db->query("SELECT COUNT(*) FROM pedidos");
        $count = (int) $stmt->fetchColumn();
        return '3LD-' . date('Y') . '-' . str_pad((string) ($count + 1), 4, '0', STR_PAD_LEFT);
    }

    private function listadoCobranza(bool $porItem): array
    {
        $cuenta = new CuentaCorriente($this->db);
        $webPagado = "COALESCE(p.mercadopago_status, '') = 'approved'";
        // El cobro histórico local cerraba la venta. Un pago web no acreditaba la entrega.
        $estado = static fn(string $alias) => "CASE WHEN {$alias}.estado <> 'cobrado' THEN {$alias}.estado
            WHEN p.fecha_entrega_real IS NOT NULL OR NOT ({$webPagado}) THEN 'entregado' ELSE 'aprobado' END";
        $estadoItem = $estado('pi');
        $aplicado = $cuenta->aplicadoLineaSql('pi');
        $importe = CuentaCorriente::importeLineaSql('pi');
        $saldo = "GREATEST(0, {$importe} - ({$aplicado}))";
        $cobrado = "(pi.estado = 'cobrado' OR {$webPagado} OR (({$aplicado}) > 0 AND {$saldo} = 0))";
        $entregadoCobrado = "(({$estadoItem}) = 'entregado' AND {$cobrado})";
        $saldoEntregado = "CASE WHEN ({$estadoItem}) = 'entregado' AND NOT (pi.estado = 'cobrado' OR {$webPagado})
            AND p.estado NOT IN ('anulado','cancelado') THEN {$saldo} ELSE 0 END";

        if ($porItem) return [$estadoItem, $saldoEntregado, $entregadoCobrado];
        $estadoPedido = $estado('p');
        $items = "FROM pedido_items pi WHERE pi.pedido_id = p.id";
        $saldoPedido = "COALESCE((SELECT SUM({$saldoEntregado}) {$items}), 0)";
        $cerrado = "(({$estadoPedido}) = 'entregado'
            AND EXISTS (SELECT 1 {$items} AND {$entregadoCobrado})
            AND NOT EXISTS (SELECT 1 {$items} AND pi.estado NOT IN ('anulado','cancelado') AND NOT {$entregadoCobrado}))";
        return [$estadoPedido, $saldoPedido, $cerrado];
    }

    private function agregarResumenCobranza(array &$filas): void
    {
        foreach ($filas as &$fila) {
            $fila['saldo_entregado'] = (int) $fila['saldo_entregado'];
            if ($fila['estado'] === 'cobrado' || $fila['mercadopago_status'] === 'approved') {
                $fila['cobranza'] ??= ['estado' => 'cobrado', 'saldo' => 0];
            } elseif ($fila['saldo_entregado'] > 0) {
                $fila['cobranza'] ??= ['estado' => 'pendiente', 'saldo' => $fila['saldo_entregado']];
            }
        }
    }

    public function findAll(array $params, int $perPage, int $offset): array
    {
        PedidosTienda::ensureSchema($this->db);
        $q          = $params['q']          ?? '';
        $estadosStr = $params['estados']    ?? ($params['estado'] ?? '');
        $clientesStr= $params['cliente_ids'] ?? ($params['cliente_id'] ?? '');

        $estados    = !empty($estadosStr) ? explode(',', $estadosStr) : [];
        $clienteIds = !empty($clientesStr) ? array_filter(array_map('intval', explode(',', $clientesStr))) : [];

        $where = "WHERE 1=1";
        $binds = [];
        $where .= $this->filtroOrigen($params['origen'] ?? '');
        $where .= match ($params['bandeja'] ?? '') {
            'sin_atender' => ' AND ' . PedidosTienda::SIN_ATENDER,
            'pagados' => ' AND ' . PedidosTienda::PAGO,
            'pendientes' => ' AND NOT COALESCE((' . PedidosTienda::PAGO . '), FALSE)',
            default => '',
        };

        if (!empty($q)) {
            $where  .= " AND (p.numero_pedido LIKE ? OR c.nombre LIKE ?)";
            $like    = "%{$q}%";
            $binds   = array_merge($binds, [$like, $like]);
        }

        $resumenCobranza = ($params['listado_cobranza'] ?? '') === '1';
        $estadoOperacion = 'p.estado';
        $saldoEntregado = '0';
        if ($resumenCobranza) {
            [$estadoOperacion, $saldoEntregado, $entregadoCobrado] = $this->listadoCobranza(false);
            if (($params['ocultar_cobrados'] ?? '') === '1') $where .= " AND NOT ({$entregadoCobrado})";
        }

        if (!empty($estados)) {
            $placeholders = implode(',', array_fill(0, count($estados), '?'));
            $where .= " AND ({$estadoOperacion}) IN ($placeholders)";
            $binds = array_merge($binds, $estados);
        }

        if (!empty($clienteIds)) {
            $placeholders = implode(',', array_fill(0, count($clienteIds), '?'));
            $where .= " AND p.cliente_id IN ($placeholders)";
            $binds = array_merge($binds, $clienteIds);
        }

        $stmtCount = $this->db->prepare(
            "SELECT COUNT(*) AS total, COALESCE(SUM({$saldoEntregado}), 0) AS saldo_entregado FROM pedidos p LEFT JOIN clientes c ON c.id = p.cliente_id LEFT JOIN pedido_origen o ON o.pedido_id = p.id {$where}"
        );
        $stmtCount->execute($binds);
        $conteo = $stmtCount->fetch(PDO::FETCH_ASSOC);
        $total = (int) $conteo['total'];
        $columnasCobranza = $resumenCobranza ? "({$estadoOperacion}) AS estado_operativo, {$saldoEntregado} AS saldo_entregado, " : '';

        $sql = "SELECT {$columnasCobranza}p.id, p.numero_pedido, p.estado, p.subtotal, p.descuento_pct,
                       p.impuesto_pct, p.total, p.fecha_entrega_estimada,
                       p.fecha_entrega_real, p.notas, p.created_at, p.updated_at,
                       p.mercadopago_status,
                       " . PedidosTienda::ORIGEN . " AS origen,
                       " . PedidosTienda::CAMPOS . ",
                       (SELECT COALESCE(SUM(pi.cantidad * COALESCE(pi.costo_unitario, pr.precio_costo, 0)), 0)
                        FROM pedido_items pi LEFT JOIN productos pr ON pr.id = pi.producto_id
                        WHERE pi.pedido_id = p.id AND pi.estado <> 'anulado') AS costo_total,
                       (SELECT COUNT(*) FROM pedido_items pi LEFT JOIN productos pr ON pr.id = pi.producto_id
                        WHERE pi.pedido_id = p.id AND pi.estado <> 'anulado'
                          AND pi.costo_unitario IS NULL AND pr.precio_costo IS NULL) AS items_sin_costo,
                       c.id AS cliente_id, c.nombre AS cliente_nombre,
                       c.email AS cliente_email, c.telefono AS cliente_telefono
                FROM pedidos p
                LEFT JOIN clientes c ON c.id = p.cliente_id
                LEFT JOIN pedido_origen o ON o.pedido_id = p.id
                {$where}
                ORDER BY " . (($params['origen'] ?? '') === 'tienda' ? 'COALESCE(o.pago_at, p.created_at)' : 'p.created_at') . " DESC, p.id DESC
                LIMIT {$perPage} OFFSET {$offset}";

        $stmt = $this->db->prepare($sql);
        $stmt->execute($binds);
        $pedidos = $stmt->fetchAll();
        foreach ($pedidos as &$pedido) {
            if ($pedido['origen'] === 'tienda') {
                $ficha = PedidosTienda::ficha($pedido);
                $pedido['entrega_tienda'] = $ficha['entrega'] ?? null;
                $pedido['comprador_tienda'] = $ficha['nombre'] ?? null;
            }
            unset($pedido['compra']);
            $pedido['costo_total'] = round((float)$pedido['costo_total'], 2);
            $pedido['margen_bruto'] = round((float)$pedido['total'] - $pedido['costo_total'], 2);
            $pedido['margen'] = (float)$pedido['total'] > 0
                ? round($pedido['margen_bruto'] / (float)$pedido['total'] * 100, 2) : 0.0;
        }
        unset($pedido);

        $this->estadosDeCobro($pedidos);
        $resultado = ['data' => $pedidos, 'total' => $total];
        if ($resumenCobranza) {
            $this->agregarResumenCobranza($resultado['data']);
            $resultado['saldo_entregado'] = (int) $conteo['saldo_entregado'];
        }
        return $resultado;
    }

    private function filtroOrigen(mixed $origen): string
    {
        $campo = PedidosTienda::ORIGEN;
        return match ($origen) {
            'tienda' => " AND {$campo} = 'tienda'",
            'local' => " AND {$campo} IN ('pos', 'manual')",
            'sin_confirmar' => " AND {$campo} = 'sin_confirmar'",
            'no_tienda' => " AND {$campo} <> 'tienda'",
            default => '',
        };
    }

    public function findById(int $id): ?array
    {
        PedidosTienda::ensureSchema($this->db);
        $stmt = $this->db->prepare(
            "SELECT p.*, c.nombre AS cliente_nombre, c.email AS cliente_email,
                    c.telefono AS cliente_telefono, c.empresa AS cliente_empresa,
                    " . PedidosTienda::ORIGEN . " AS origen, " . PedidosTienda::CAMPOS . "
             FROM pedidos p
             LEFT JOIN clientes c ON c.id = p.cliente_id
             LEFT JOIN pedido_origen o ON o.pedido_id = p.id
             WHERE p.id = ?"
        );
        $stmt->execute([$id]);
        $pedido = $stmt->fetch();

        if (!$pedido) return null;
        $pedido['compra_tienda'] = $pedido['origen'] === 'tienda' ? PedidosTienda::ficha($pedido) : null;
        unset($pedido['compra']);

        $stmtItems = $this->db->prepare(
            "SELECT pi.*, pr.nombre AS producto_nombre, pr.sku AS producto_sku,
                    pr.unidad_medida, pr.precio_costo AS producto_precio_costo,
                    COALESCE(NULLIF(pi.archivo_url, ''), pr.archivo_url) AS archivo_url
             FROM pedido_items pi
             LEFT JOIN productos pr ON pr.id = pi.producto_id
             WHERE pi.pedido_id = ?
             ORDER BY pi.id ASC"
        );
        $stmtItems->execute([$id]);
        $pedido['items'] = $stmtItems->fetchAll();

        $costoTotal = 0.0;
        $itemsSinCosto = 0;

        foreach ($pedido['items'] as $item) {
            if (($item['estado'] ?? '') === 'anulado') {
                continue;
            }

            $cantidad = isset($item['cantidad']) ? (float)$item['cantidad'] : 1.0;

            $costoUnitario = null;
            if ($item['costo_unitario'] !== null) {
                // Respetar costo histÃ³rico explÃ­cito (incluyendo costo cero 0.00)
                $costoUnitario = (float)$item['costo_unitario'];
            } elseif (array_key_exists('producto_precio_costo', $item) && $item['producto_precio_costo'] !== null) {
                // Fallback al precio_costo del producto SOLO si el costo histÃ³rico es NULL
                $costoUnitario = (float)$item['producto_precio_costo'];
            }

            if ($costoUnitario !== null) {
                $costoTotal += $cantidad * $costoUnitario;
            } else {
                // Indicar cuÃ¡ntos Ã­tems no tienen costo definido, sin inventarlo
                $itemsSinCosto++;
            }
        }

        $costoTotal = round($costoTotal, 2);
        $totalPedido = (float)($pedido['total'] ?? 0);
        $margenBruto = round($totalPedido - $costoTotal, 2);
        $margen = $totalPedido > 0 ? round(($margenBruto / $totalPedido) * 100, 2) : 0.0;

        $pedido['costo_total'] = $costoTotal;
        $pedido['margen_bruto'] = $margenBruto;
        $pedido['margen'] = $margen;
        $pedido['items_sin_costo'] = $itemsSinCosto;

        $stmtHist = $this->db->prepare(
            "SELECT h.*, u.nombre AS usuario_nombre
             FROM pedido_historial h
             LEFT JOIN usuarios u ON u.id = h.usuario_id
             WHERE h.pedido_id = ?
             ORDER BY h.created_at ASC"
        );
        $stmtHist->execute([$id]);
        $pedido['historial'] = $stmtHist->fetchAll();

        $pedidos = [$pedido];
        $this->estadosDeCobro($pedidos);
        $this->estadosDeCobro($pedidos[0]['items'], true);
        $pedidos[0]['cuenta_corriente_activa'] = (new CuentaCorriente($this->db))->activa((int) $pedido['cliente_id']);
        return $pedidos[0];
    }

    public function create(array $body, ?int $usuarioId): array
    {
        PedidosTienda::ensureSchema($this->db);
        $cuenta = new CuentaCorriente($this->db);
        $cobroPos = $body['cobro_pos'] ?? null;
        $clienteCuenta = (int) $body['cliente_id'];
        if ($cobroPos !== null) {
            if (($body['origen'] ?? '') !== 'pos' || !is_array($cobroPos)
                || !is_string($cobroPos['clave'] ?? null) || !preg_match('/^[a-f0-9-]{36}$/i', $cobroPos['clave'])
                || !is_int($cobroPos['importe'] ?? null) || $cobroPos['importe'] <= 0 || $cobroPos['importe'] > 999999999999
                || !in_array($cobroPos['medio'] ?? null, CuentaCorriente::MEDIOS, true)
                || !in_array($body['estado'] ?? '', ['aprobado', 'en_produccion', 'terminado', 'entregado'], true)) {
                throw new \DomainException('RevisÃ¡ el estado de la venta, el importe y el medio de cobro.');
            }
            $cuenta->instalar();
        }
        $this->db->beginTransaction();

        try {
            $estadoInicial = !empty($body['estado']) ? (string) $body['estado'] : 'presupuesto';
            if ($cuenta->disponible()) $cuenta->bloquearCliente($clienteCuenta);
            if ($cobroPos !== null && ($existente = $cuenta->pedidoDeCobro($clienteCuenta, $cobroPos['clave']))) {
                $this->db->commit();
                return $this->getPedidoBase($existente);
            }
            $numeroPedido = $this->generarNumeroPedido();
            if ($estadoInicial === 'cobrado' && $cuenta->activa($clienteCuenta)) {
                throw new \DomainException('RegistrÃ¡ el cobro desde la cuenta corriente, despuÃ©s de crear el pedido.');
            }

            $stmtPed = $this->db->prepare(
                "INSERT INTO pedidos
                    (numero_pedido, cliente_id, estado, subtotal, descuento_pct,
                     impuesto_pct, total, margen_bruto, fecha_entrega_estimada, notas,
                     created_at, updated_at)
                 VALUES (?, ?, ?, 0, ?, ?, 0, 0, ?, ?, NOW(), NOW())"
            );
            $stmtPed->execute([
                $numeroPedido,
                (int) $body['cliente_id'],
                $estadoInicial,
                (float) ($body['descuento_pct']        ?? 0),
                (float) ($body['impuesto_pct']         ?? 0),
                $body['fecha_entrega_estimada']        ?? null,
                $body['notas']                         ?? null,
            ]);

            $pedidoId = (int) $this->db->lastInsertId();
            $origen = ($body['origen'] ?? '') === 'pos' ? 'pos' : 'manual';
            $variantes = [];

            $items = $body['items'] ?? [];
            if ($estadoInicial !== 'presupuesto' || ($body['origen'] ?? '') === 'pos') {
                (new StockVenta($this->db))->validar($items, $pedidoId);
            }
            foreach ($items as $item) {
                $cantidad    = (float) ($item['cantidad']    ?? 1);
                $precioUnit  = (float) ($item['precio_unit'] ?? 0);
                $descuentoPct = (float) ($item['descuento_pct'] ?? 0);
                $productoId  = !empty($item['producto_id']) ? (int) $item['producto_id'] : null;

                if ($precioUnit <= 0 && $productoId) {
                    $stmtProd = $this->db->prepare("SELECT precio_venta, precio_mayorista, precios_cantidad, estructura_precio_id FROM productos WHERE id = ?");
                    $stmtProd->execute([$productoId]);
                    $prod = $stmtProd->fetch();
                    if ($prod) {
                        $precioUnit = (float)$prod['precio_venta'];

                        // Verificar si califica para escala de precios por volumen
                        $escalas = [];
                        if (!empty($prod['estructura_precio_id'])) {
                            try {
                                $stEp = $this->db->prepare('SELECT escalas FROM estructuras_precio_cantidad WHERE id = ? LIMIT 1');
                                $stEp->execute([(int)$prod['estructura_precio_id']]);
                                $epEsc = $stEp->fetchColumn();
                                if (!empty($epEsc)) {
                                    $escalas = is_string($epEsc) ? json_decode($epEsc, true) : $epEsc;
                                }
                            } catch (\Throwable $e) {}
                        }
                        if (empty($escalas) && !empty($prod['precios_cantidad'])) {
                            $escalas = is_string($prod['precios_cantidad']) ? json_decode($prod['precios_cantidad'], true) : $prod['precios_cantidad'];
                        }

                        $scalePrice = null;
                        if (is_array($escalas) && !empty($escalas)) {
                            $bestQty = 0;
                            foreach ($escalas as $esc) {
                                $eq = (int)($esc['cantidad'] ?? 0);
                                $ep = (float)($esc['precio'] ?? -1);
                                if ($eq > $bestQty && $eq <= $cantidad && $ep >= 0) {
                                    $bestQty = $eq;
                                    $scalePrice = $ep;
                                }
                            }
                        }

                        if ($scalePrice !== null) {
                            // La escala por volumen es predominante
                            $precioUnit = $scalePrice;
                        } elseif (!empty($body['cliente_id'])) {
                            $stmtCli = $this->db->prepare("SELECT tipo_cliente, descuento_porcentaje FROM clientes WHERE id = ?");
                            $stmtCli->execute([(int)$body['cliente_id']]);
                            $cli = $stmtCli->fetch();
                            if ($cli && $cli['tipo_cliente'] === 'mayorista') {
                                if (!empty($prod['precio_mayorista']) && (float)$prod['precio_mayorista'] > 0) {
                                    $precioUnit = (float)$prod['precio_mayorista'];
                                } else {
                                    $precioUnit = round($precioUnit * 0.8, 2);
                                }
                            }
                            if ($cli && !empty($cli['descuento_porcentaje']) && (float)$cli['descuento_porcentaje'] > 0) {
                                $precioUnit = round($precioUnit * (1 - (float)$cli['descuento_porcentaje'] / 100), 2);
                            }
                        }
                    }
                }
                $subtotal    = $cantidad * $precioUnit * (1 - $descuentoPct / 100);
                $costoUnit   = isset($item['costo_unitario']) ? (float) $item['costo_unitario'] : (isset($item['precio_costo']) ? (float) $item['precio_costo'] : null);
                $archivoUrl  = !empty($item['archivo_url']) ? trim((string)$item['archivo_url']) : null;
                $stmtItem = $this->db->prepare(
                    "INSERT INTO pedido_items
                        (pedido_id, producto_id, descripcion, cantidad, precio_unit,
                         costo_unitario, descuento_pct, subtotal, notas, archivo_url, estado, created_at)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())"
                );
                $stmtItem->execute([
                    $pedidoId,
                    $productoId,
                    $item['descripcion'] ?? null,
                    $cantidad,
                    $precioUnit,
                    $costoUnit,
                    $descuentoPct,
                    $subtotal,
                    $item['notas'] ?? null,
                    $archivoUrl,
                    $estadoInicial,
                ]);

                $itemId = (int) $this->db->lastInsertId();
                if ($origen === 'pos' && $productoId && !empty($item['selected_piece_ids'])) {
                    $lookup = $this->db->prepare('SELECT piezas FROM productos WHERE id = ?');
                    $lookup->execute([$productoId]);
                    $options = \App\Services\SalesReport::options($lookup->fetchColumn());
                    $ids = is_array($item['selected_piece_ids']) ? $item['selected_piece_ids'] : [];
                    $chosen = array_values(array_filter($options, static fn($piece) => in_array($piece['id'], $ids, true)));
                    if ($chosen && count($chosen) === count($ids)) {
                        $variantes[$itemId] = ['producto'=>$productoId, 'piezas'=>$chosen];
                    }
                }
                if (in_array($estadoInicial, ['entregado', 'cobrado'], true)) {
                    $this->procesarStockItem($itemId, $estadoInicial);
                }
            }

            (new PedidosTienda($this->db))->registrar($pedidoId, $origen, null, null,
                $variantes ? ['variantes'=>$variantes] : null);
            $this->recalcularTotales($pedidoId);
            if ($cobroPos !== null) $cuenta->registrarCobroPos($clienteCuenta, $pedidoId, $cobroPos, $usuarioId);

            if (in_array($estadoInicial, ['entregado', 'cobrado'], true)) {
                $pStmt = $this->db->prepare("SELECT total FROM pedidos WHERE id = ?");
                $pStmt->execute([$pedidoId]);
                $pedTotal = (float) $pStmt->fetchColumn();

                $this->db->prepare(
                    "UPDATE clientes SET
                        total_compras     = total_compras + ?,
                        cantidad_pedidos  = cantidad_pedidos + 1,
                        updated_at        = NOW()
                     WHERE id = ?"
                )->execute([$pedTotal, (int)$body['cliente_id']]);
            }

            $this->db->prepare(
                "INSERT INTO pedido_historial (pedido_id, estado_nuevo, nota, usuario_id, created_at)
                 VALUES (?, ?, 'Pedido creado', ?, NOW())"
            )->execute([$pedidoId, $estadoInicial, $usuarioId]);

            if ($estadoInicial === 'entregado' && $cobroPos === null) $cuenta->aplicarCredito($clienteCuenta);
            $this->db->commit();

            return $this->getPedidoBase($pedidoId);
        } catch (\Throwable $e) {
            $this->db->rollBack();
            throw $e;
        }
    }

    public function update(int $id, array $body): array
    {
        return $this->enCuenta($id, false, function (CuentaCorriente $cuenta, int $cliente) use ($id, $body) {
            $actual = $this->getPedidoBase($id);
            foreach (['cliente_id', 'descuento_pct', 'impuesto_pct'] as $campo) {
                if (array_key_exists($campo, $body) && (float) $body[$campo] !== (float) ($actual[$campo] ?? 0)) {
                    $cuenta->proteger($id);
                    break;
                }
            }
            return $this->updateInterno($id, $body);
        });
    }

    private function updateInterno(int $id, array $body): array
    {
        $fields = [];
        $binds  = [];

        $map = [
            'cliente_id'             => 'int',
            'notas'                  => 'string',
            'fecha_entrega_estimada' => 'string',
            'descuento_pct'          => 'float',
            'impuesto_pct'           => 'float',
            'margen_bruto'           => 'float',
        ];

        foreach ($map as $field => $type) {
            if (array_key_exists($field, $body)) {
                $fields[] = "{$field} = ?";
                if ($type === 'float')       $binds[] = (float) $body[$field];
                elseif ($type === 'int')     $binds[] = (int) $body[$field];
                else                         $binds[] = (string) $body[$field];
            }
        }

        if (!empty($fields)) {
            $fields[] = "updated_at = NOW()";
            $binds[]  = $id;
            $this->db->prepare("UPDATE pedidos SET " . implode(', ', $fields) . " WHERE id = ?")
               ->execute($binds);
            $this->recalcularTotales($id);
        }

        return $this->getPedidoBase($id);
    }

    public function delete(int $id, ?int $usuarioId = null): void
    {
        $this->enCuenta($id, false, function (CuentaCorriente $cuenta, int $cliente) use ($id, $usuarioId) {
            $cuenta->proteger($id);
            $this->deleteInterno($id, $usuarioId);
        });
    }

    private function deleteInterno(int $id, ?int $usuarioId = null): void
    {
        $propia = !$this->db->inTransaction();
        if ($propia) $this->db->beginTransaction();
        try {
            $items = $this->db->prepare("SELECT id FROM pedido_items WHERE pedido_id = ? AND stock_descontado = 1");
            $items->execute([$id]);
            foreach ($items->fetchAll(PDO::FETCH_COLUMN) as $item) $this->procesarStockItem((int) $item, 'anulado');
            $this->db->prepare("DELETE FROM pedido_items WHERE pedido_id = ?")->execute([$id]);
            try {
                $this->db->prepare("DELETE FROM pedido_historial WHERE pedido_id = ?")->execute([$id]);
            } catch (Throwable $e) {}
            $this->db->prepare("DELETE FROM pedidos WHERE id = ?")->execute([$id]);
            if ($propia) $this->db->commit();
        } catch (Throwable $e) {
            if ($propia) $this->db->rollBack();
            throw $e;
        }
    }

    public function updateItem(int $itemId, array $body, ?int $usuarioId = null): array
    {
        return $this->enCuenta($itemId, true, function (CuentaCorriente $cuenta, int $cliente) use ($itemId, $body, $usuarioId) {
            return $this->updateItemInterno($itemId, $body, $usuarioId);
        });
    }

    private function updateItemInterno(int $itemId, array $body, ?int $usuarioId = null): array
    {
        $stmt = $this->db->prepare("SELECT * FROM pedido_items WHERE id = ?");
        $stmt->execute([$itemId]);
        $item = $stmt->fetch();
        if (!$item) {
            throw new Exception("Item no encontrado");
        }

        $pedidoId = (int)$item['pedido_id'];
        $cantidad = array_key_exists('cantidad', $body) ? (float)$body['cantidad'] : (float)$item['cantidad'];
        if ($cantidad !== (float) $item['cantidad'] && !empty($item['stock_descontado'])) {
            throw new \DomainException('RevertÃ­ la entrega antes de cambiar la cantidad de un artÃ­culo ya descontado.');
        }
        $precioUnit = array_key_exists('precio_unit', $body) ? (float)$body['precio_unit'] : (float)$item['precio_unit'];
        $descuentoPct = array_key_exists('descuento_pct', $body) ? (float)$body['descuento_pct'] : (float)($item['descuento_pct'] ?? 0);
        $subtotal = $cantidad * $precioUnit * (1 - $descuentoPct / 100);

        if ($cantidad !== (float) $item['cantidad'] || $precioUnit !== (float) $item['precio_unit']
            || $descuentoPct !== (float) ($item['descuento_pct'] ?? 0)) {
            (new CuentaCorriente($this->db))->proteger($pedidoId, $itemId);
        }

        $costoUnit = array_key_exists('costo_unitario', $body)
            ? ($body['costo_unitario'] !== null && $body['costo_unitario'] !== '' ? (float)$body['costo_unitario'] : null)
            : (isset($item['costo_unitario']) ? (float)$item['costo_unitario'] : null);

        $descripcion = array_key_exists('descripcion', $body) ? $body['descripcion'] : $item['descripcion'];
        $notas = array_key_exists('notas', $body) ? $body['notas'] : $item['notas'];
        $archivoUrl = array_key_exists('archivo_url', $body) ? (!empty($body['archivo_url']) ? trim((string)$body['archivo_url']) : null) : ($item['archivo_url'] ?? null);

        $stmtUpdate = $this->db->prepare(
            "UPDATE pedido_items SET
                cantidad = ?,
                precio_unit = ?,
                costo_unitario = ?,
                descuento_pct = ?,
                subtotal = ?,
                descripcion = ?,
                notas = ?,
                archivo_url = ?
             WHERE id = ?"
        );
        $stmtUpdate->execute([
            $cantidad,
            $precioUnit,
            $costoUnit,
            $descuentoPct,
            $subtotal,
            $descripcion,
            $notas,
            $archivoUrl,
            $itemId
        ]);

        if ($cantidad !== (float) $item['cantidad'] && !in_array($item['estado'], ['presupuesto', 'anulado'], true)) {
            (new StockVenta($this->db))->pedido($pedidoId);
        }
        $this->recalcularTotales($pedidoId);
        $this->sincronizarEstadoPedido($pedidoId, $usuarioId);

        $stmtNew = $this->db->prepare(
            "SELECT pi.*, pr.nombre AS producto_nombre, COALESCE(NULLIF(pi.archivo_url, ''), pr.archivo_url) AS archivo_url FROM pedido_items pi
             LEFT JOIN productos pr ON pr.id = pi.producto_id WHERE pi.id = ?"
        );
        $stmtNew->execute([$itemId]);
        return $stmtNew->fetch() ?: [];
    }

    public function deleteItem(int $itemId, ?int $usuarioId = null): void
    {
        $this->enCuenta($itemId, true, function (CuentaCorriente $cuenta, int $cliente) use ($itemId, $usuarioId) {
            $cuenta->proteger(0, $itemId);
            $this->deleteItemInterno($itemId, $usuarioId);
        });
    }

    private function deleteItemInterno(int $itemId, ?int $usuarioId = null): void
    {
        $stmt = $this->db->prepare("SELECT * FROM pedido_items WHERE id = ?");
        $stmt->execute([$itemId]);
        $item = $stmt->fetch();
        if (!$item) return;

        $pedidoId = (int)$item['pedido_id'];

        if (!empty($item['stock_descontado']) && !empty($item['producto_id'])) {
            $this->procesarStockItem($itemId, 'anulado');
        }

        $this->db->prepare("DELETE FROM pedido_items WHERE id = ?")->execute([$itemId]);

        $this->recalcularTotales($pedidoId);
        $this->sincronizarEstadoPedido($pedidoId, $usuarioId);
    }

    public function addItem(int $pedidoId, array $body, ?int $usuarioId): array
    {
        return $this->enCuenta($pedidoId, false, function (CuentaCorriente $cuenta, int $cliente) use ($pedidoId, $body, $usuarioId) {
            return $this->addItemInterno($pedidoId, $body, $usuarioId);
        });
    }

    private function addItemInterno(int $pedidoId, array $body, ?int $usuarioId): array
    {
        $cantidad     = (float) ($body['cantidad']     ?? 1);
        $precioUnit   = (float) ($body['precio_unit']  ?? 0);
        $descuentoPct = (float) ($body['descuento_pct'] ?? 0);
        $productoId   = !empty($body['producto_id']) ? (int) $body['producto_id'] : null;

        $estadoItem = 'presupuesto';
        if ($productoId && in_array($this->findEstado($pedidoId), ['aprobado', 'en_produccion', 'terminado', 'entregado', 'cobrado'], true)) {
            $esReventa = (new StockVenta($this->db))->validar([['producto_id' => $productoId, 'cantidad' => $cantidad]], $pedidoId);
            if ($esReventa) $estadoItem = 'aprobado';
        }

        if ($precioUnit <= 0 && $productoId) {
            $stmtProd = $this->db->prepare("SELECT precio_venta, precio_mayorista FROM productos WHERE id = ?");
            $stmtProd->execute([$productoId]);
            $prod = $stmtProd->fetch();
            if ($prod) {
                $precioUnit = (float)$prod['precio_venta'];
                $stmtPed = $this->db->prepare("SELECT cliente_id FROM pedidos WHERE id = ?");
                $stmtPed->execute([$pedidoId]);
                $clienteId = (int)$stmtPed->fetchColumn();
                if ($clienteId > 0) {
                    $stmtCli = $this->db->prepare("SELECT tipo_cliente, descuento_porcentaje FROM clientes WHERE id = ?");
                    $stmtCli->execute([$clienteId]);
                    $cli = $stmtCli->fetch();
                    if ($cli && $cli['tipo_cliente'] === 'mayorista') {
                        if (!empty($prod['precio_mayorista']) && (float)$prod['precio_mayorista'] > 0) {
                            $precioUnit = (float)$prod['precio_mayorista'];
                        } else {
                            $precioUnit = round($precioUnit * 0.8, 2);
                        }
                    }
                    if ($cli && !empty($cli['descuento_porcentaje']) && (float)$cli['descuento_porcentaje'] > 0) {
                        $precioUnit = round($precioUnit * (1 - (float)$cli['descuento_porcentaje'] / 100), 2);
                    }
                }
            }
        }

        $subtotal     = $cantidad * $precioUnit * (1 - $descuentoPct / 100);
        $costoUnit    = isset($body['costo_unitario']) ? (float) $body['costo_unitario'] : (isset($body['precio_costo']) ? (float) $body['precio_costo'] : null);
        $archivoUrl   = !empty($body['archivo_url']) ? trim((string)$body['archivo_url']) : null;
        $stmt = $this->db->prepare(
            "INSERT INTO pedido_items
                (pedido_id, producto_id, descripcion, cantidad, precio_unit,
                 costo_unitario, descuento_pct, subtotal, notas, archivo_url, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())"
        );
        $stmt->execute([
            $pedidoId,
            !empty($body['producto_id']) ? (int) $body['producto_id'] : null,
            $body['descripcion'] ?? null,
            $cantidad,
            $precioUnit,
            $costoUnit,
            $descuentoPct,
            $subtotal,
            $body['notas'] ?? null,
            $archivoUrl,
            $estadoItem,
        ]);

        $itemId = (int) $this->db->lastInsertId();
        if ($estadoItem === 'aprobado') (new StockVenta($this->db))->pedido($pedidoId);
        $this->recalcularTotales($pedidoId);
        $this->sincronizarEstadoPedido($pedidoId, $usuarioId);

        $stmtItem = $this->db->prepare(
            "SELECT pi.*, pr.nombre AS producto_nombre, COALESCE(NULLIF(pi.archivo_url, ''), pr.archivo_url) AS archivo_url FROM pedido_items pi
             LEFT JOIN productos pr ON pr.id = pi.producto_id WHERE pi.id = ?"
        );
        $stmtItem->execute([$itemId]);

        return $stmtItem->fetch();
    }

    public function cambiarEstado(int $id, string $nuevoEstado, ?string $nota, ?int $usuarioId): array
    {
        return $this->enCuenta($id, false, function (CuentaCorriente $cuenta, int $cliente) use ($id, $nuevoEstado, $nota, $usuarioId) {
            return $this->cambiarEstadoInterno($id, $nuevoEstado, $nota, $usuarioId, $cuenta, $cliente);
        });
    }

    private function cambiarEstadoInterno(int $id, string $nuevoEstado, ?string $nota, ?int $usuarioId, CuentaCorriente $cuenta, int $cliente): array
    {
        $stmt = $this->db->prepare("SELECT id, estado, cliente_id, total, mercadopago_status FROM pedidos WHERE id = ?");
        $stmt->execute([$id]);
        $pedido = $stmt->fetch();
        $activa = $cuenta->activa($cliente);
        if ($activa && $nuevoEstado === 'cobrado') {
            throw new \DomainException('RegistrÃ¡ el cobro desde la cuenta corriente del cliente.');
        }
        if (in_array($nuevoEstado, ['presupuesto', 'anulado', 'cobrado'], true)) $cuenta->proteger($id);

        $propia = !$this->db->inTransaction();
        if ($propia) $this->db->beginTransaction();

        try {
            $this->db->prepare(
                "UPDATE pedidos SET estado = ?, updated_at = NOW()
                 " . ($nuevoEstado === 'entregado' ? ", fecha_entrega_real = COALESCE(fecha_entrega_real, NOW())" : "") . "
                 WHERE id = ?"
            )->execute([$nuevoEstado, $id]);

            $this->db->prepare(
                "INSERT INTO pedido_historial
                    (pedido_id, estado_anterior, estado_nuevo, nota, usuario_id, created_at)
                 VALUES (?, ?, ?, ?, ?, NOW())"
            )->execute([
                $id,
                $pedido['estado'],
                $nuevoEstado,
                $nota,
                $usuarioId,
            ]);

            if (!in_array($nuevoEstado, ['presupuesto', 'anulado'], true)) {
                (new StockVenta($this->db))->pedido($id);
            }

            // Sync all active items to the new state
            $stmtItems = $this->db->prepare("SELECT id, estado FROM pedido_items WHERE pedido_id = ? AND estado != 'anulado'");
            $stmtItems->execute([$id]);
            $items = $stmtItems->fetchAll();

            foreach ($items as $item) {
                // Legacy paid lines retain their paid state.
                if ($activa && ($pedido['mercadopago_status'] ?? '') !== 'approved' && $item['estado'] === 'cobrado') {
                    if ($nuevoEstado === 'anulado') throw new \DomainException('El pedido contiene artÃ­culos cobrados antes de la apertura.');
                    continue;
                }
                if ($item['estado'] !== $nuevoEstado) {
                    if ($activa && $nuevoEstado === 'entregado') $cuenta->registrarEntrega((int) $item['id']);
                    if ($activa && $item['estado'] === 'entregado') $cuenta->borrarEntrega((int) $item['id']);
                    $this->procesarStockItem((int)$item['id'], $nuevoEstado);
                    $this->db->prepare("UPDATE pedido_items SET estado = ? WHERE id = ?")->execute([$nuevoEstado, $item['id']]);
                }
            }

            if (in_array($nuevoEstado, ['entregado', 'cobrado'], true) && !in_array($pedido['estado'], ['entregado', 'cobrado'], true)) {
                $this->db->prepare(
                    "UPDATE clientes SET
                        total_compras     = total_compras + ?,
                        cantidad_pedidos  = cantidad_pedidos + 1,
                        updated_at        = NOW()
                     WHERE id = ?"
                )->execute([$pedido['total'], $pedido['cliente_id']]);
            } elseif (in_array($pedido['estado'], ['entregado', 'cobrado'], true) && $nuevoEstado === 'anulado') {
                $this->db->prepare(
                    "UPDATE clientes SET
                        total_compras     = GREATEST(0, total_compras - ?),
                        cantidad_pedidos  = GREATEST(0, cantidad_pedidos - 1),
                        updated_at        = NOW()
                     WHERE id = ?"
                )->execute([$pedido['total'], $pedido['cliente_id']]);
            }

            if ($activa && $nuevoEstado === 'entregado') $cuenta->aplicarCredito($cliente);
            if ($propia) $this->db->commit();
            return $this->getPedidoBase($id);
        } catch (\Throwable $e) {
            if ($propia) $this->db->rollBack();
            throw $e;
        }
    }

    public function findAllItems(array $params, int $perPage, int $offset): array
    {
        PedidosTienda::ensureSchema($this->db);
        $q          = $params['q']          ?? '';
        $estadosStr = $params['estados']    ?? ($params['estado'] ?? '');
        $clientesStr= $params['cliente_ids'] ?? ($params['cliente_id'] ?? '');

        $estados    = !empty($estadosStr) ? explode(',', $estadosStr) : [];
        $clienteIds = !empty($clientesStr) ? array_filter(array_map('intval', explode(',', $clientesStr))) : [];

        $where = "WHERE 1=1";
        $binds = [];
        $where .= $this->filtroOrigen($params['origen'] ?? '');
        if (!empty($params['solo_fabricacion'])) {
            $where .= " AND COALESCE(pr.tipo, '') <> 'comprado'
                AND (pi.producto_id IS NOT NULL OR (
                    COALESCE(pi.descripcion, '') NOT LIKE 'Costo de Envío:%'
                    AND COALESCE(pi.notas, '') NOT LIKE 'Correo Arg.%'
                ))";
        }
        if ((int) ($params['pedido_id'] ?? 0) > 0) {
            $where .= ' AND pi.pedido_id = ?';
            $binds[] = (int) $params['pedido_id'];
        }


        if (!empty($q)) {
            $where  .= " AND (pi.descripcion LIKE ? OR pr.nombre LIKE ? OR c.nombre LIKE ? OR p.numero_pedido LIKE ?)";
            $like    = "%{$q}%";
            $binds   = array_merge($binds, [$like, $like, $like, $like]);
        }

        $resumenCobranza = ($params['listado_cobranza'] ?? '') === '1';
        $estadoOperacion = 'pi.estado';
        $saldoEntregado = '0';
        if ($resumenCobranza) {
            [$estadoOperacion, $saldoEntregado, $entregadoCobrado] = $this->listadoCobranza(true);
            if (($params['ocultar_cobrados'] ?? '') === '1') $where .= " AND NOT ({$entregadoCobrado})";
        }

        if (!empty($estados)) {
            $placeholders = implode(',', array_fill(0, count($estados), '?'));
            $where .= " AND ({$estadoOperacion}) IN ($placeholders)";
            $binds = array_merge($binds, $estados);
        }

        if (!empty($clienteIds)) {
            $placeholders = implode(',', array_fill(0, count($clienteIds), '?'));
            $where .= " AND p.cliente_id IN ($placeholders)";
            $binds = array_merge($binds, $clienteIds);
        }

        $stmtCount = $this->db->prepare(
            "SELECT COUNT(*) AS total, COALESCE(SUM({$saldoEntregado}), 0) AS saldo_entregado FROM pedido_items pi
             LEFT JOIN pedidos p ON p.id = pi.pedido_id
             LEFT JOIN productos pr ON pr.id = pi.producto_id
             LEFT JOIN clientes c ON c.id = p.cliente_id
                LEFT JOIN pedido_origen o ON o.pedido_id = p.id
             {$where}"
        );
        $stmtCount->execute($binds);
        $conteo = $stmtCount->fetch(PDO::FETCH_ASSOC);
        $total = (int) $conteo['total'];
        $columnasCobranza = $resumenCobranza ? "({$estadoOperacion}) AS estado_operativo, {$saldoEntregado} AS saldo_entregado, " : '';

        $sql = "SELECT {$columnasCobranza}p.mercadopago_status, pi.*, COALESCE(NULLIF(pi.descripcion, ''), pr.nombre, 'ArtÃ­culo sin nombre') AS producto_nombre,
                       pr.variante AS producto_variante, pr.nombre AS producto_base_nombre,
                       pr.imagen_url AS producto_imagen_url, p.notas AS pedido_notas,
                       COALESCE(NULLIF(pi.archivo_url, ''), pr.archivo_url) AS archivo_url,
                       p.numero_pedido, p.fecha_entrega_estimada, p.created_at AS pedido_fecha,
                        " . PedidosTienda::ORIGEN . " AS origen,
                       c.id AS cliente_id, c.nombre AS cliente_nombre, p.descuento_pct AS pedido_descuento_pct
                FROM pedido_items pi
                LEFT JOIN pedidos p ON p.id = pi.pedido_id
                LEFT JOIN productos pr ON pr.id = pi.producto_id
                LEFT JOIN clientes c ON c.id = p.cliente_id
                LEFT JOIN pedido_origen o ON o.pedido_id = p.id
                {$where}
                ORDER BY p.created_at DESC, pi.id DESC
                LIMIT {$perPage} OFFSET {$offset}";

        $stmt = $this->db->prepare($sql);
        $stmt->execute($binds);
        $items = $stmt->fetchAll();

        $this->estadosDeCobro($items, true);
        $resultado = ['data' => $items, 'total' => $total];
        if ($resumenCobranza) {
            $this->agregarResumenCobranza($resultado['data']);
            $resultado['saldo_entregado'] = (int) $conteo['saldo_entregado'];
        }
        return $resultado;
    }

    public function cambiarEstadoItem(int $itemId, string $nuevoEstado, ?int $usuarioId): void
    {
        $this->enCuenta($itemId, true, function (CuentaCorriente $cuenta, int $cliente) use ($itemId, $nuevoEstado, $usuarioId) {
            $this->cambiarEstadoItemInterno($itemId, $nuevoEstado, $usuarioId, $cuenta, $cliente);
        });
    }

    private function cambiarEstadoItemInterno(int $itemId, string $nuevoEstado, ?int $usuarioId, CuentaCorriente $cuenta, int $cliente): void
    {
        $stmt = $this->db->prepare("SELECT id, pedido_id, estado FROM pedido_items WHERE id = ?");
        $stmt->execute([$itemId]);
        $item = $stmt->fetch();

        if (!$item) throw new \DomainException('El artÃ­culo no existe.');
        $activa = $cuenta->activa($cliente);
        if (in_array($nuevoEstado, ['presupuesto', 'anulado', 'cobrado'], true)) {
            $cuenta->proteger((int) $item['pedido_id'], $itemId);
        }
        if ($activa) {
            $pedido = $this->getPedidoBase((int) $item['pedido_id']);
            if ($nuevoEstado === 'cobrado' || ($item['estado'] === 'cobrado' && ($pedido['mercadopago_status'] ?? '') !== 'approved')) {
                throw new \DomainException('Los cobros se gestionan desde la cuenta corriente del cliente.');
            }
            if ($nuevoEstado === 'entregado' && $item['estado'] !== 'entregado') $cuenta->registrarEntrega($itemId);
            if ($nuevoEstado !== 'entregado' && $item['estado'] === 'entregado') $cuenta->borrarEntrega($itemId);
        }

        if (!in_array($nuevoEstado, ['presupuesto', 'anulado'], true)) {
            (new StockVenta($this->db))->pedido((int) $item['pedido_id']);
        }
        $this->procesarStockItem($itemId, $nuevoEstado);
        $this->db->prepare("UPDATE pedido_items SET estado = ? WHERE id = ?")->execute([$nuevoEstado, $itemId]);
        $this->sincronizarEstadoPedido((int) $item['pedido_id'], $usuarioId);
        if ($activa && $nuevoEstado === 'entregado') $cuenta->aplicarCredito($cliente);
    }

    public function getPedidoBase(int $id): ?array
    {
        $stmt = $this->db->prepare(
            "SELECT p.*, c.nombre AS cliente_nombre FROM pedidos p
             LEFT JOIN clientes c ON c.id = p.cliente_id WHERE p.id = ?"
        );
        $stmt->execute([$id]);
        $res = $stmt->fetch();
        return $res ?: null;
    }

    public function exists(int $id): bool
    {
        $check = $this->db->prepare("SELECT id FROM pedidos WHERE id = ?");
        $check->execute([$id]);
        return (bool) $check->fetch();
    }
    
    public function findEstado(int $id): ?string
    {
        $stmt = $this->db->prepare("SELECT estado FROM pedidos WHERE id = ?");
        $stmt->execute([$id]);
        $row = $stmt->fetch();
        return $row ? $row['estado'] : null;
    }

    public function simularEntrega(int $pedidoId): array
    {
        $stmtItems = $this->db->prepare("SELECT producto_id, cantidad FROM pedido_items WHERE pedido_id = ? AND estado != 'anulado'");
        $stmtItems->execute([$pedidoId]);
        $items = $stmtItems->fetchAll();

        $impactos = [];

        foreach ($items as $item) {
            $productoId = $item['producto_id'];
            if (!$productoId) continue;

            $stmtProd = $this->db->prepare("SELECT nombre, stock_actual, tipo FROM productos WHERE id = ?");
            $stmtProd->execute([$productoId]);
            $producto = $stmtProd->fetch();
            if (!$producto) continue;

            if ($producto['stock_actual'] >= $item['cantidad']) {
                $impactos[] = [
                    'tipo' => 'producto_terminado',
                    'nombre' => $producto['nombre'],
                    'cantidad' => $item['cantidad'],
                    'accion' => 'Descontar de estanterÃ­a'
                ];
            } else {
                $stockDisponible = max(0, $producto['stock_actual']);
                $faltante = $item['cantidad'] - $stockDisponible;

                if ($stockDisponible > 0) {
                    $impactos[] = [
                        'tipo' => 'producto_terminado',
                        'nombre' => $producto['nombre'],
                        'cantidad' => $stockDisponible,
                        'accion' => 'Descontar de estanterÃ­a'
                    ];
                }

                $stmtReceta = $this->db->prepare(
                    "SELECT r.cantidad, p.nombre 
                     FROM producto_recetas r 
                     JOIN productos p ON p.id = r.insumo_id 
                     WHERE r.producto_id = ?"
                );
                $stmtReceta->execute([$productoId]);
                $receta = $stmtReceta->fetchAll();

                if (!empty($receta)) {
                    foreach ($receta as $insumo) {
                        $impactos[] = [
                            'tipo' => 'insumo',
                            'nombre' => $insumo['nombre'] . ' (para ' . $producto['nombre'] . ')',
                            'cantidad' => $insumo['cantidad'] * $faltante,
                            'accion' => 'Descontar por ensamblaje automÃ¡tico'
                        ];
                    }
                } else {
                    $impactos[] = [
                        'tipo' => 'producto_terminado',
                        'nombre' => $producto['nombre'],
                        'cantidad' => $faltante,
                            'accion' => $producto['tipo'] === 'comprado'
                                ? 'Stock de reventa insuficiente para entregar'
                                : 'Cubrir con impresiÃ³n a pedido'
                    ];
                }
            }
        }

        return $impactos;
    }

    public function procesarStockItem(int $itemId, string $nuevoEstado): void
    {
        $ownsTransaction = !$this->db->inTransaction();
        if ($ownsTransaction) $this->db->beginTransaction();
        try {
            $this->actualizarStockItem($itemId, $nuevoEstado);
            if ($ownsTransaction) $this->db->commit();
        } catch (\Throwable $error) {
            if ($ownsTransaction && $this->db->inTransaction()) $this->db->rollBack();
            throw $error;
        }
    }

    private function actualizarStockItem(int $itemId, string $nuevoEstado): void
    {
        $stmtItem = $this->db->prepare("SELECT producto_id, pedido_id, cantidad, stock_descontado FROM pedido_items WHERE id = ? FOR UPDATE");
        $stmtItem->execute([$itemId]);
        $item = $stmtItem->fetch();

        if (!$item || !$item['producto_id']) return;

        $debeEstarDescontado = in_array($nuevoEstado, ['entregado', 'cobrado'], true);
        $estaDescontado = (bool) $item['stock_descontado'];
        if ($estaDescontado && !$debeEstarDescontado && $nuevoEstado !== 'anulado') {
            $pago = $this->db->prepare("SELECT mercadopago_status FROM pedidos WHERE id = ?");
            $pago->execute([$item['pedido_id']]);
            $debeEstarDescontado = $pago->fetchColumn() === 'approved';
        }

        if ($debeEstarDescontado && !$estaDescontado) {
            $stock = new StockVenta($this->db);
            $stock->movimiento($itemId, (int) $item['producto_id'], 0.0, 'venta');
            $this->aplicarAutoConsumoItem($itemId, (int) $item['producto_id'], (float) $item['cantidad'], $stock);
            $this->db->prepare("UPDATE pedido_items SET stock_descontado = 1 WHERE id = ?")->execute([$itemId]);
        } elseif (!$debeEstarDescontado && $estaDescontado) {
            if (!(new StockVenta($this->db))->revertir($itemId)) {
                $this->restaurarStockItem((int) $item['producto_id'], (float) $item['cantidad']);
            }
            $this->db->prepare("UPDATE pedido_items SET stock_descontado = 0 WHERE id = ?")->execute([$itemId]);
        }
    }

    private function aplicarAutoConsumoItem(int $itemId, int $productoId, float $cantidad, StockVenta $stock, array $padres = []): void
    {
        $stmtProd = $this->db->prepare("SELECT id, nombre, stock_actual, piezas, tipo FROM productos WHERE id = ? FOR UPDATE");
        $stmtProd->execute([$productoId]);
        $producto = $stmtProd->fetch();
        if (!$producto) return;

        if (isset($padres[$productoId])) throw new \DomainException('Hay un kit que se incluye a sÃ­ mismo.');
        if ($producto['tipo'] === 'comprado') {
            if ((float) $producto['stock_actual'] < $cantidad) {
                throw new \DomainException('Stock insuficiente para ' . $producto['nombre'] . '.');
            }
            $stock->movimiento($itemId, $productoId, -$cantidad, 'venta');
            return;
        }

        // Comprobar si el producto es un Kit o Combo con artÃ­culos componentes
        $piezas = !empty($producto['piezas']) ? (is_string($producto['piezas']) ? json_decode($producto['piezas'], true) : $producto['piezas']) : [];
        $hasComponents = false;
        if (is_array($piezas) && !empty($piezas)) {
            foreach ($piezas as $comp) {
                if (!empty($comp['producto_id'])) {
                    $hasComponents = true;
                    $compProdId = (int)$comp['producto_id'];
                    $compQty = (float)($comp['cantidad'] ?? 1) * $cantidad;
                    // Descontar automÃ¡ticamente el stock del producto componente
                    $this->aplicarAutoConsumoItem($itemId, $compProdId, $compQty, $stock, $padres + [$productoId => true]);
                }
            }
        }

        if ($hasComponents) {
            return;
        }

        // LÃ³gica estÃ¡ndar para producto unitario
        if ($producto['stock_actual'] >= $cantidad) {
            $stock->movimiento($itemId, $productoId, -$cantidad, 'venta');
        } else {
            $stockDisponible = max(0, $producto['stock_actual']);
            $faltante = $cantidad - $stockDisponible;

            if ($stockDisponible > 0) {
                $stock->movimiento($itemId, $productoId, -$stockDisponible, 'venta');
            }

            $stmtReceta = $this->db->prepare("SELECT insumo_id, cantidad FROM producto_recetas WHERE producto_id = ?");
            $stmtReceta->execute([$productoId]);
            $receta = $stmtReceta->fetchAll();

            if (!empty($receta)) {
                foreach ($receta as $insumo) {
                    $cantidadADescontar = $insumo['cantidad'] * $faltante;
                    $disponible = $this->db->prepare('SELECT stock_actual FROM productos WHERE id = ? FOR UPDATE');
                    $disponible->execute([$insumo['insumo_id']]);
                    if ((float) $disponible->fetchColumn() < $cantidadADescontar) {
                        throw new \DomainException('Faltan insumos para registrar el ensamble de ' . $producto['nombre'] . '.');
                    }
                    $stock->movimiento($itemId, (int) $insumo['insumo_id'], -$cantidadADescontar, 'produccion');
                }
            }
        }
    }

    private function restaurarStockItem(int $productoId, float $cantidad): void
    {
        $stmtProd = $this->db->prepare("SELECT id, nombre, stock_actual, piezas, tipo FROM productos WHERE id = ?");
        $stmtProd->execute([$productoId]);
        $producto = $stmtProd->fetch();
        if (!$producto) return;

        $piezas = !empty($producto['piezas']) ? (is_string($producto['piezas']) ? json_decode($producto['piezas'], true) : $producto['piezas']) : [];
        if (is_array($piezas) && !empty($piezas)) {
            $hasComponents = false;
            foreach ($piezas as $comp) {
                if (!empty($comp['producto_id'])) {
                    $hasComponents = true;
                    $compProdId = (int)$comp['producto_id'];
                    $compQty = (float)($comp['cantidad'] ?? 1) * $cantidad;
                    $this->restaurarStockItem($compProdId, $compQty);
                }
            }
            if ($hasComponents) {
                return;
            }
        }

        $this->db->prepare("UPDATE productos SET stock_actual = stock_actual + ?, updated_at = NOW() WHERE id = ?")->execute([$cantidad, $productoId]);
        $this->db->prepare("INSERT INTO movimientos_stock (producto_id, cantidad, tipo_movimiento, notas) VALUES (?, ?, 'anulacion_venta', 'RestauraciÃ³n de stock')")->execute([$productoId, $cantidad]);
    }
}
