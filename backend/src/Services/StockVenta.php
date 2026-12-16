<?php

declare(strict_types=1);

namespace App\Services;

use DomainException;
use PDO;

final class StockVenta
{
    public const VIGENCIA_CHECKOUT = 15;
    public const RESERVA_CHECKOUT = 30;
    public const NOTA = 'Inventario de línea de pedido';

    public function __construct(private PDO $db) {}

    public function pedido(int $pedidoId): void
    {
        $items = $this->db->prepare("SELECT producto_id, cantidad FROM pedido_items
            WHERE pedido_id = ? AND estado <> 'anulado' AND stock_descontado = 0");
        $items->execute([$pedidoId]);
        $this->validar($items->fetchAll(PDO::FETCH_ASSOC), $pedidoId);
    }

    /**
     * Validate resale articles while holding their product rows until the order is saved.
     * The same article can occur in several lines or linked kit components.
     */
    public function validar(array $items, int $pedidoId = 0): bool
    {
        $cantidades = [];
        $detalle = $this->db->prepare('SELECT tipo, piezas FROM productos WHERE id = ?');
        $catalogo = [];
        $recorrer = function (array &$totales, int $id, float $cantidad, array $padres = []) use (&$recorrer, &$catalogo, $detalle): void {
            if (!$id || $cantidad <= 0) return;
            if (isset($padres[$id])) throw new DomainException('Hay un kit que se incluye a sí mismo.');
            if (!array_key_exists($id, $catalogo)) {
                $detalle->execute([$id]);
                $catalogo[$id] = $detalle->fetch(PDO::FETCH_ASSOC);
            }
            $producto = $catalogo[$id];
            if (!$producto) return;
            $piezas = $producto['tipo'] === 'comprado' ? [] : (json_decode((string) $producto['piezas'], true) ?: []);
            foreach ($piezas as $pieza) {
                if (empty($pieza['producto_id'])) continue;
                $recorrer($totales, (int) $pieza['producto_id'], $cantidad * (float) ($pieza['cantidad'] ?? 1), $padres + [$id => true]);
            }
            if ($producto['tipo'] === 'comprado') $totales[$id] = ($totales[$id] ?? 0) + $cantidad;
        };
        foreach ($items as $item) $recorrer($cantidades, (int) ($item['producto_id'] ?? 0), (float) ($item['cantidad'] ?? 1));
        if (!$cantidades) return false;

        ksort($cantidades, SORT_NUMERIC);
        $producto = $this->db->prepare('SELECT nombre, stock_actual FROM productos WHERE id = ? FOR UPDATE');
        $fisicos = [];
        foreach ($cantidades as $id => $cantidad) {
            $producto->execute([$id]);
            $fisicos[$id] = $producto->fetch(PDO::FETCH_ASSOC);
            if (!$fisicos[$id]) throw new DomainException('El artículo de reventa ya no está disponible.');
        }

        $minutos = self::RESERVA_CHECKOUT;
        $ids = implode(',', array_fill(0, count($cantidades), '?'));
        $reservas = $this->db->prepare("SELECT i.producto_id, i.cantidad FROM pedido_items i
            JOIN pedidos p ON p.id = i.pedido_id LEFT JOIN pedido_origen o ON o.pedido_id = p.id
            JOIN productos articulo ON articulo.id = i.producto_id
            WHERE (i.producto_id IN ({$ids}) OR articulo.piezas LIKE ?) AND p.id <> ? AND i.stock_descontado = 0
            AND p.estado <> 'anulado' AND i.estado <> 'anulado' AND (
                i.estado IN ('aprobado', 'en_produccion', 'terminado') OR
                (o.stock_pendiente = 1 AND p.mercadopago_status = 'approved') OR
                (o.origen = 'tienda' AND i.estado = 'presupuesto' AND
                    (p.mercadopago_status IN ('approved', 'pending', 'in_process', 'authorized')
                    OR (COALESCE(p.mercadopago_status, '') NOT IN ('rejected', 'cancelled', 'refunded', 'charged_back')
                        AND p.created_at >= DATE_SUB(NOW(), INTERVAL {$minutos} MINUTE))))
            ) FOR UPDATE");
        $reservas->execute([...array_keys($cantidades), '%"producto_id"%', $pedidoId]);
        $reservado = [];
        foreach ($reservas->fetchAll(PDO::FETCH_ASSOC) as $linea) {
            $recorrer($reservado, (int) $linea['producto_id'], (float) $linea['cantidad']);
        }
        foreach ($cantidades as $id => $cantidad) {
            $fila = $fisicos[$id];
            $disponible = max(0, round((float) $fila['stock_actual'] - ($reservado[$id] ?? 0), 2));
            if (round($cantidad, 2) > $disponible) {
                throw new DomainException("Stock insuficiente para {$fila['nombre']}. Disponible: {$disponible}.");
            }
        }
        return true;
    }

    public function movimiento(int $itemId, int $productoId, float $cantidad, string $tipo): void
    {
        if ($cantidad !== 0.0) {
            $stmt = $this->db->prepare('UPDATE productos SET stock_actual = stock_actual + ?, updated_at = NOW() WHERE id = ?');
            $stmt->execute([$cantidad, $productoId]);
        }
        $stmt = $this->db->prepare('INSERT INTO movimientos_stock (producto_id, cantidad, tipo_movimiento, referencia_id, notas) VALUES (?, ?, ?, ?, ?)');
        $stmt->execute([$productoId, $cantidad, $tipo, $itemId, self::NOTA]);
    }

    public function revertir(int $itemId): bool
    {
        $stmt = $this->db->prepare('SELECT producto_id, COALESCE(SUM(cantidad), 0) AS neto FROM movimientos_stock
            WHERE referencia_id = ? AND notas = ? GROUP BY producto_id ORDER BY producto_id');
        $stmt->execute([$itemId, self::NOTA]);
        $movimientos = $stmt->fetchAll(PDO::FETCH_ASSOC);
        foreach ($movimientos as $movimiento) {
            $neto = (float) $movimiento['neto'];
            if ($neto < 0) $this->movimiento($itemId, (int) $movimiento['producto_id'], -$neto, 'anulacion_venta');
        }
        return (bool) $movimientos;
    }
}
