<?php

declare(strict_types=1);

use App\Database;
use App\Services\StockVenta;

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require __DIR__ . '/../vendor/autoload.php';

$config = require __DIR__ . '/../config/config.php';
$db = (new Database($config))->getConnection();
$aplicar = ($argv[1] ?? '') === '--aplicar';
$concepto = 'Inventario inicial 3LD: conteo confirmado de artículos impresos en cero';

$articulos = "COALESCE(es_insumo, 0) = 0 AND tipo <> 'comprado'";
$consulta = $db->query("SELECT id, nombre, stock_actual FROM productos WHERE {$articulos} AND stock_actual <> 0 ORDER BY id");
foreach ($consulta as $producto) {
    printf("%d | %s | %s -> 0\n", $producto['id'], $producto['nombre'], $producto['stock_actual']);
}
if (!$aplicar) {
    echo "Vista previa. Para registrar los ajustes en esta base, ejecutar con --aplicar.\n";
    exit;
}

$lock = $db->query("SELECT GET_LOCK('3ld_inventario_inicial_impresos', 5)");
if ((int) $lock->fetchColumn() !== 1) throw new RuntimeException('Hay otro ajuste de inventario en ejecución.');

try {
    $db->beginTransaction();
    $anteriores = $db->prepare('SELECT 1 FROM movimientos_stock WHERE notas = ? LIMIT 1');
    $anteriores->execute([$concepto]);
    if ($anteriores->fetchColumn()) throw new RuntimeException('El ajuste inicial ya fue registrado.');
    $consulta = $db->query("SELECT id, stock_actual FROM productos WHERE {$articulos} AND stock_actual <> 0 ORDER BY id FOR UPDATE");
    $productos = $consulta->fetchAll();
    $movimiento = $db->prepare("INSERT INTO movimientos_stock (producto_id, cantidad, tipo_movimiento, notas) VALUES (?, ?, 'ajuste_manual', ?)");
    $actualizar = $db->prepare("UPDATE productos SET stock_actual = 0, estado_stock = 'custom', updated_at = NOW() WHERE id = ?");
    $marcarHistorico = $db->prepare("INSERT INTO movimientos_stock (producto_id, cantidad, tipo_movimiento, referencia_id, notas)
        SELECT i.producto_id, 0, 'venta', i.id, ? FROM pedido_items i
        JOIN productos p ON p.id = i.producto_id
        WHERE i.stock_descontado = 1 AND COALESCE(p.es_insumo, 0) = 0 AND p.tipo <> 'comprado'
        AND NOT EXISTS (SELECT 1 FROM movimientos_stock m WHERE m.referencia_id = i.id AND m.notas = ?)");
    // Historic deliveries cannot regenerate units already removed on the inventory count.
    $marcarHistorico->execute([StockVenta::NOTA, StockVenta::NOTA]);
    foreach ($productos as $producto) {
        $movimiento->execute([$producto['id'], -(float) $producto['stock_actual'], $concepto]);
        $actualizar->execute([$producto['id']]);
    }
    $db->commit();
    printf("Ajuste registrado para %d artículos.\n", count($productos));
} catch (Throwable $error) {
    if ($db->inTransaction()) $db->rollBack();
    throw $error;
} finally {
    $db->query("SELECT RELEASE_LOCK('3ld_inventario_inicial_impresos')");
}
