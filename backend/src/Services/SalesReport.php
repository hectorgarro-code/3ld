<?php
declare(strict_types=1);

namespace App\Services;

use DateTimeImmutable;
use DateTimeZone;
use InvalidArgumentException;
use PDO;

final class SalesReport
{
    public function __construct(private PDO $db) {}

    /** A fixed combo is a single product. Its components aren't customer choices. */
    public static function options(mixed $raw): array
    {
        $pieces = is_string($raw) ? json_decode($raw, true) : $raw;
        if (!is_array($pieces)) return [];
        $out = [];
        foreach ($pieces as $piece) {
            if (!is_array($piece) || !empty($piece['producto_id'])) return [];
            $name = trim((string)($piece['nombre'] ?? ''));
            if ($name !== '') $out[] = ['id'=>(string)(($piece['id'] ?? '') ?: $name), 'nombre'=>$name];
        }
        return $out;
    }

    private static function date(mixed $s): DateTimeImmutable
    {
        if (is_string($s) && preg_match('/^\d{4}-\d{2}-\d{2}$/D', $s)) {
            $d = DateTimeImmutable::createFromFormat('!Y-m-d', $s, new DateTimeZone('America/Argentina/Buenos_Aires'));
            if ($d && $d->format('Y-m-d') === $s) return $d;
        }
        throw new InvalidArgumentException('Revisá las fechas del informe.');
    }

    private static function previousSelection(string $description, array $product): array
    {
        // Only accept an exact historic storefront title. Never infer from free text or customer notes.
        $clean = preg_replace('/ \(Color: [^()]*\)$/u', '', $description);
        $prefix = $product['name'] . ' (';
        if (!str_starts_with($clean, $prefix) || !str_ends_with($clean, ')')) return [];
        $text = substr($clean, strlen($prefix), -1);
        $names = explode(', ', $text);
        $found = [];
        foreach ($product['options'] as $piece) {
            if (str_contains($piece['nombre'], ', ')) return [];
            if (in_array($piece['nombre'], $names, true)) $found[] = $piece;
        }
        return count($found) === count($names) && implode(', ', array_column($found, 'nombre')) === $text ? $found : [];
    }

    public function read(array $params): array
    {
        $start = self::date($params['desde'] ?? null);
        $end = self::date($params['hasta'] ?? null);
        $days = (int)$start->diff($end)->format('%r%a') + 1;
        if ($days < 1 || $days > 366) throw new InvalidArgumentException('Elegí entre 1 y 366 días consecutivos.');
        $previous = $start->modify("-$days days")->format('Y-m-d');
        $products = [];
        $catalog = $this->db->query('SELECT id,nombre,piezas,activo,es_vendible,tipo,stock_actual,stock_minimo FROM productos');
        while ($p = $catalog->fetch(PDO::FETCH_ASSOC)) {
            $id = (int)$p['id'];
            $products[$id] = [
                'id'=>$id, 'name'=>$p['nombre'], 'options'=>self::options($p['piezas']),
                'active'=>(bool)$p['activo'] && (bool)$p['es_vendible'],
                'resale'=>$p['tipo'] === 'comprado', 'stock'=>(float)$p['stock_actual'], 'min'=>(float)$p['stock_minimo'],
            ];
        }
        $origin = PedidosTienda::ORIGEN;
        $sql = "SELECT p.id AS pedido,p.numero_pedido,p.created_at,p.descuento_pct,p.fecha_entrega_estimada,
                p.mercadopago_status,$origin AS canal,o.compra,
                i.id,i.producto_id,i.cantidad,i.subtotal,i.estado,i.descripcion
            FROM pedidos p JOIN pedido_items i ON i.pedido_id=p.id
            LEFT JOIN pedido_origen o ON o.pedido_id=p.id
            WHERE p.created_at >= ? AND p.created_at < ?
              AND p.estado NOT IN ('anulado','cancelado','presupuesto')
              AND i.estado IN ('aprobado','en_produccion','terminado','entregado','cobrado')
              AND i.producto_id IS NOT NULL AND i.cantidad > 0
            ORDER BY p.created_at DESC,p.id DESC,i.id";
        $stmt = $this->db->prepare($sql);
        $stmt->execute([$previous,$end->modify('+1 day')->format('Y-m-d')]);
        $lines = [];
        $used = [];
        $last = null;
        while ($r = $stmt->fetch(PDO::FETCH_ASSOC)) {
            $status = $r['mercadopago_status'];
            if (($r['canal'] === 'tienda' || $status) && $status !== 'approved') continue;
            $id = (int)$r['producto_id'];
            $order = (int)$r['pedido'];
            if ($last !== $order) {
                $snapshot = json_decode((string)$r['compra'], true)['variantes'] ?? [];
                $last = $order;
            }
            $products[$id] ??= ['id'=>$id,'name'=>"Producto archivado #$id",'options'=>[],'active'=>false,'resale'=>false,'stock'=>0,'min'=>0];
            $used[$id] = true;
            $saved = $snapshot[$r['id']] ?? [];
            $choices = (int)($saved['producto'] ?? 0) === $id ? self::options($saved['piezas'] ?? []) : [];
            $source = $choices ? 'registro' : '';
            if (!$choices && $r['canal'] === 'tienda' && $products[$id]['options']) {
                $choices = self::previousSelection((string)$r['descripcion'], $products[$id]);
                if ($choices) $source = 'descripción';
            }
            $lines[] = [
                'order'=>$order, 'number'=>$r['numero_pedido'], 'date'=>substr($r['created_at'],0,10),
                'channel'=>$r['canal'], 'product'=>$id, 'qty'=>(float)$r['cantidad'],
                'cents'=>(int)round((float)$r['subtotal'] * (100 - (float)$r['descuento_pct'])),
                'state'=>$r['estado'], 'due'=>substr((string)$r['fecha_entrega_estimada'],0,10),
                'options'=>$choices, 'source'=>$source,
            ];
        }
        return ['previous'=>$previous, 'days'=>$days, 'lines'=>$lines,
            'catalog'=>array_values(array_filter($products,static fn($p)=>$p['active'] || isset($used[$p['id']])) )];
    }
}
