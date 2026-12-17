<?php

declare(strict_types=1);

namespace App\Services;

use App\Helpers\PaymentVerification;
use App\Repositories\PedidoRepository;
use PDO;
use Throwable;

final class PedidosTienda
{
    public const ORIGEN = "COALESCE(o.origen, CASE WHEN p.numero_pedido LIKE 'WEB-%' THEN 'tienda' ELSE 'sin_confirmar' END)";
    public const PAGO = "p.mercadopago_status = 'approved'";
    public const SIN_ATENDER = self::PAGO . " AND o.atendido_at IS NULL AND p.estado <> 'entregado'";
    public const CAMPOS = "o.compra, o.pago_at, o.atendido_at, o.aviso_enviado_at, o.aviso_intentos, o.stock_pendiente";

    private static ?\WeakMap $schemas = null;

    public function __construct(private PDO $db) {}

    public static function ensureSchema(PDO $db): void
    {
        self::$schemas ??= new \WeakMap();
        if (isset(self::$schemas[$db])) return;
        try {
            $db->query('SELECT pedido_id FROM pedido_origen LIMIT 0');
            self::$schemas[$db] = true;
            return;
        } catch (\PDOException $e) {
            if ((string) $e->getCode() !== '42S02') throw $e;
        }

        $db->exec("CREATE TABLE IF NOT EXISTS pedido_origen (
            pedido_id INT UNSIGNED PRIMARY KEY,
            origen ENUM('tienda', 'pos', 'manual') NOT NULL,
            checkout_key CHAR(64) CHARACTER SET ascii COLLATE ascii_bin UNIQUE,
            checkout_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin,
            compra JSON,
            pago_url TEXT,
            pago_at DATETIME,
            atendido_at DATETIME,
            atendido_por INT UNSIGNED,
            aviso_enviado_at DATETIME,
            aviso_intentos SMALLINT UNSIGNED NOT NULL DEFAULT 0,
            aviso_proximo_at DATETIME,
            stock_pendiente TINYINT NOT NULL DEFAULT 0,
            INDEX idx_pedido_aviso (aviso_proximo_at),
            FOREIGN KEY (pedido_id) REFERENCES pedidos(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
        self::$schemas[$db] = true;
    }

    public function registrar(int $id, string $origen, ?string $key = null, ?string $hash = null, ?array $compra = null): void
    {
        $stmt = $this->db->prepare('INSERT INTO pedido_origen (pedido_id, origen, checkout_key, checkout_hash, compra)
            VALUES (?, ?, ?, ?, ?)');
        $stmt->execute([$id, $origen, $key, $hash, $compra === null ? null : json_encode($compra, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE)]);
    }

    public function checkout(string $key): ?array
    {
        $stmt = $this->db->prepare('SELECT p.id, p.numero_pedido, p.estado, p.mercadopago_status, p.mercadopago_preference_id,
            o.checkout_hash, o.pago_url, UNIX_TIMESTAMP(p.created_at) AS inicio_checkout FROM pedido_origen o JOIN pedidos p ON p.id = o.pedido_id WHERE o.checkout_key = ?');
        $stmt->execute([$key]);
        return $stmt->fetch(PDO::FETCH_ASSOC) ?: null;
    }

    public function guardarPreferencia(int $id, string $preference, string $url): void
    {
        $stmt = $this->db->prepare('UPDATE pedidos p JOIN pedido_origen o ON o.pedido_id = p.id
            SET p.mercadopago_preference_id = ?, o.pago_url = ? WHERE p.id = ?');
        $stmt->execute([$preference, $url, $id]);
    }

    public function pendientes(): array
    {
        $from = " FROM pedidos p LEFT JOIN pedido_origen o ON o.pedido_id = p.id
            WHERE " . self::ORIGEN . " = 'tienda' AND " . self::SIN_ATENDER;
        $total = (int) $this->db->query('SELECT COUNT(*)' . $from)->fetchColumn();
        $pedidos = $this->db->query('SELECT p.id, p.numero_pedido, p.total, COALESCE(o.pago_at, p.created_at) AS fecha'
            . $from . ' ORDER BY fecha DESC, p.id DESC LIMIT 5')->fetchAll(PDO::FETCH_ASSOC);
        return ['total' => $total, 'pedidos' => $pedidos];
    }

    public function marcarAtendido(int $id, ?int $usuario): bool
    {
        $stmt = $this->db->prepare("INSERT INTO pedido_origen (pedido_id, origen, atendido_at, atendido_por)
            SELECT p.id, 'tienda', NOW(), ? FROM pedidos p LEFT JOIN pedido_origen o ON o.pedido_id = p.id
            WHERE p.id = ? AND " . self::ORIGEN . " = 'tienda' AND " . self::SIN_ATENDER . "
            ON DUPLICATE KEY UPDATE atendido_por = IF(pedido_origen.atendido_at IS NULL, VALUES(atendido_por), pedido_origen.atendido_por),
                atendido_at = COALESCE(pedido_origen.atendido_at, VALUES(atendido_at))");
        $stmt->execute([$usuario, $id]);
        if ($stmt->rowCount() > 0) return true;

        $stmt = $this->db->prepare("SELECT atendido_at FROM pedido_origen WHERE pedido_id = ? AND origen = 'tienda'");
        $stmt->execute([$id]);
        return (bool) $stmt->fetchColumn();
    }

    public function registrarPago(int $id): void
    {
        $stmt = $this->db->prepare("INSERT INTO pedido_origen (pedido_id, origen, pago_at, aviso_proximo_at)
            VALUES (?, 'tienda', NOW(), NOW()) ON DUPLICATE KEY UPDATE aviso_proximo_at = IF(pago_at IS NULL, NOW(), aviso_proximo_at),
            pago_at = COALESCE(pago_at, VALUES(pago_at))");
        $stmt->execute([$id]);
    }

    /** Persiste la acreditación y su aviso en la misma transacción. */
    public function aplicarPago(array $pago): ?array
    {
        $reference = (string) ($pago['external_reference'] ?? '');
        $id = ctype_digit($reference) ? (int) $reference : 0;
        $paymentId = (string) ($pago['id'] ?? '');
        $status = $pago['status'] ?? '';
        if (!$id || $paymentId === '' || !in_array($status, [
            'approved', 'pending', 'in_process', 'authorized', 'rejected', 'cancelled', 'refunded', 'charged_back', 'in_mediation',
        ], true)) return null;

        $this->db->beginTransaction();
        try {
            $stmt = $this->db->prepare("SELECT p.id, p.numero_pedido, p.estado, p.total, p.mercadopago_payment_id,
                p.mercadopago_status, p.notas, " . self::CAMPOS . ", c.email AS cliente_email,
                c.telefono AS cliente_telefono, c.nombre AS cliente_nombre
                FROM pedidos p LEFT JOIN pedido_origen o ON o.pedido_id = p.id LEFT JOIN clientes c ON c.id = p.cliente_id
                WHERE p.id = ? AND " . self::ORIGEN . " = 'tienda' FOR UPDATE");
            $stmt->execute([$id]);
            $pedido = $stmt->fetch(PDO::FETCH_ASSOC);
            if (!$pedido || !PaymentVerification::matchesApprovedOrder(array_replace($pago, ['status' => 'approved']), $pedido)) {
                $this->db->commit();
                return null;
            }

            $samePayment = $paymentId === (string) $pedido['mercadopago_payment_id'];
            $previouslyPaid = !empty($pedido['pago_at']) || in_array($pedido['mercadopago_status'], ['approved', 'refunded', 'charged_back', 'in_mediation'], true);
            $reversal = in_array($status, ['refunded', 'charged_back', 'in_mediation'], true);
            if ($previouslyPaid && (!$samePayment || (!$reversal && $status !== 'approved')
                || ($status === 'approved' && $pedido['mercadopago_status'] !== 'in_mediation'))) {
                if (!$samePayment && $status === 'approved') error_log('3LD: segundo pago acreditado vinculado al pedido ' . $id);
                $this->db->commit();
                return null;
            }
            if ($reversal && (!$previouslyPaid || !$samePayment)) {
                $this->db->commit();
                return null;
            }
            if (!$samePayment && in_array($pedido['mercadopago_status'], ['pending', 'in_process', 'authorized'], true)
                && in_array($status, ['rejected', 'cancelled'], true)) {
                $this->db->commit();
                return null;
            }

            $firstPayment = $status === 'approved' && !$previouslyPaid;
            $estado = $firstPayment && $pedido['estado'] === 'presupuesto' ? 'aprobado' : $pedido['estado'];
            $update = $this->db->prepare("UPDATE pedidos SET estado = ?, mercadopago_payment_id = ?,
                mercadopago_status = ?, saldo_pendiente = IF(? = 'approved', 0.00, saldo_pendiente), updated_at = NOW()
                WHERE id = ?");
            $update->execute([$estado, $paymentId, $status, $status, $id]);

            if ($firstPayment) {
                if ($estado !== 'anulado') {
                    $this->db->exec('SAVEPOINT actualizar_inventario');
                    try {
                        $this->actualizarInventario($id);
                    } catch (Throwable $e) {
                        $this->db->exec('ROLLBACK TO SAVEPOINT actualizar_inventario');
                        // El taller debe enterarse del cobro aunque el inventario requiera revisión.
                        $debeRevisarStock = true;
                        error_log('3LD: falta procesar inventario del pedido web ' . $id);
                    }
                    if ($estado !== $pedido['estado']) {
                        $sync = $this->db->prepare("UPDATE pedido_items SET estado = 'aprobado' WHERE pedido_id = ? AND estado = 'presupuesto'");
                        $sync->execute([$id]);
                    }
                }
                $history = $this->db->prepare('INSERT INTO pedido_historial (pedido_id, estado_anterior, estado_nuevo, nota, created_at)
                    VALUES (?, ?, ?, ?, NOW())');
                $history->execute([$id, $pedido['estado'], $estado, "Pago acreditado por Mercado Pago (ID {$paymentId})"]);
                $this->registrarPago($id);
                if ($debeRevisarStock ?? false) {
                    $this->db->prepare('UPDATE pedido_origen SET stock_pendiente = 1 WHERE pedido_id = ?')->execute([$id]);
                }
            }
            $this->db->commit();
            return $firstPayment ? $pedido : null;
        } catch (Throwable $e) {
            $this->db->rollBack();
            throw $e;
        }
    }

    private function actualizarInventario(int $id): void
    {
        (new StockVenta($this->db))->pedido($id);
        $items = $this->db->prepare("SELECT id FROM pedido_items WHERE pedido_id = ? AND estado <> 'anulado'");
        $items->execute([$id]);
        $repository = new PedidoRepository($this->db);
        foreach ($items->fetchAll(PDO::FETCH_COLUMN) as $itemId) {
            $repository->procesarStockItem((int) $itemId, 'cobrado');
        }
    }

    public function reintentarInventario(): void
    {
        $ids = $this->db->query("SELECT p.id FROM pedidos p JOIN pedido_origen o ON o.pedido_id = p.id
            WHERE o.stock_pendiente = 1 AND p.estado <> 'anulado' AND " . self::PAGO . " ORDER BY p.id LIMIT 20")->fetchAll(PDO::FETCH_COLUMN);
        foreach ($ids as $id) {
            $this->db->beginTransaction();
            try {
                $lock = $this->db->prepare("SELECT p.id FROM pedidos p JOIN pedido_origen o ON o.pedido_id = p.id
                    WHERE p.id = ? AND o.stock_pendiente = 1 AND p.estado <> 'anulado' AND " . self::PAGO . " FOR UPDATE");
                $lock->execute([$id]);
                if ($lock->fetchColumn()) {
                    $this->actualizarInventario((int) $id);
                    $this->db->prepare('UPDATE pedido_origen SET stock_pendiente = 0 WHERE pedido_id = ?')->execute([$id]);
                }
                $this->db->commit();
            } catch (Throwable $e) {
                if ($this->db->inTransaction()) $this->db->rollBack();
                error_log('3LD: continúa pendiente el inventario del pedido web ' . $id);
            }
        }
    }

    public static function ficha(array $pedido): ?array
    {
        $compra = json_decode((string) ($pedido['compra'] ?? ''), true);
        if (is_array($compra)) return $compra;

        $lines = preg_split('/\R/u', $pedido['notas'] ?? '') ?: [];
        if (array_shift($lines) !== 'Pedido Tienda Online') return null;
        $labels = ['nombre' => 'Comprador: ', 'telefono' => 'Tel: ', 'email' => 'Email: ', 'entrega' => 'Envío: '];
        $fields = [];
        foreach ($labels as $field => $prefix) {
            $line = array_shift($lines) ?? '';
            $fields[$field] = str_starts_with($line, $prefix) ? trim(substr($line, strlen($prefix))) : '';
        }
        if (preg_match('/^(.*?) \((.*)\)$/u', $fields['entrega'], $match)) {
            $fields['entrega'] = trim($match[1]);
            $fields['direccion'] = trim($match[2]);
            if (preg_match('/^(.*) · CP (.+)$/u', $fields['direccion'], $address)) {
                $fields['direccion'] = $address[1];
                $fields['cp'] = $address[2];
            }
        }
        $fields['notas'] = trim(implode("\n", $lines));
        return $fields;
    }
}
