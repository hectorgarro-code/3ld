<?php
declare(strict_types=1);
require __DIR__.'/../vendor/autoload.php';
use App\Services\SalesReport;

function checkReport(bool $condition, string $name): void {
    if (!$condition) throw new RuntimeException($name);
    echo "OK: $name\n";
}
$db = new PDO('sqlite::memory:', null, null, [PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);
$db->exec("CREATE TABLE productos(id INTEGER, nombre TEXT, piezas TEXT, activo INTEGER, es_vendible INTEGER, tipo TEXT,stock_actual REAL,stock_minimo REAL);
CREATE TABLE pedidos(id INTEGER,numero_pedido TEXT,created_at TEXT,descuento_pct REAL,fecha_entrega_estimada TEXT,mercadopago_status TEXT,estado TEXT);
CREATE TABLE pedido_items(id INTEGER,pedido_id INTEGER,producto_id INTEGER,cantidad REAL,subtotal REAL,estado TEXT,descripcion TEXT);
CREATE TABLE pedido_origen(pedido_id INTEGER,origen TEXT,compra TEXT);");
$db->prepare("INSERT INTO productos VALUES(1,'Figuras',?,1,1,'impresion_3d',0,0)")->execute([json_encode([
    ['id'=>'a','nombre'=>'Alex','precio_costo'=>100],['id'=>'b','nombre'=>'Steve']
])]);
$products = new SalesReport($db);
$dates = ['desde'=>'2026-12-01','hasta'=>'2026-12-30'];
foreach ([
    [1,'2026-12-15','tienda','approved','aprobado','Figuras (Alex) (Color: Estándar)'],
    [2,'2026-12-02','tienda','pending','aprobado','Figuras (Steve)'],
    [3,'2026-11-20','pos',null,'entregado','selección del POS'],
    [4,'2026-12-10','manual',null,'presupuesto','Alex'],
    [5,'2026-12-16','manual',null,'anulado','Steve'],
    [6,'2026-12-14','tienda','refunded','entregado','Figuras (Steve)'],
    [7,'2026-12-30 23:59:59','manual',null,'aprobado','Alex'],
    [8,'2026-12-31','tienda','approved','aprobado','Figuras (Steve)'],
    [9,'2026-12-01','pos',null,'cobrado','Figuras (Steve)'],
    [10,'2026-12-04','pos',null,'entregado','anulado'],
] as [$id,$time,$channel,$payment,$state,$desc]) {
    $db->prepare('INSERT INTO pedidos VALUES(?,?,?,?,?,?,?)')->execute([$id,"N$id",$time,10,null,$payment,$state]);
    $snapshot = ['telefono'=>'privado'];
    if ($id===3) $snapshot['variantes'][$id]=['producto'=>1,'piezas'=>[['id'=>'old','nombre'=>'Modelo retirado']]];
    $db->prepare('INSERT INTO pedido_origen VALUES(?,?,?)')->execute([$id,$channel,json_encode($snapshot)]);
    $db->prepare('INSERT INTO pedido_items VALUES(?,?,?,?,?,?,?)')->execute([$id,$id,1,2,1000,$id===10?'anulado':$state,$desc]);
}
$db->exec("INSERT INTO pedido_items VALUES(22,1,NULL,1,1500,'aprobado','Envío')");
$result=$products->read($dates);
$lines=array_column($result['lines'],null,'order');
checkReport($result['previous']==='2026-11-01' && array_keys($lines)===[7,1,9,3],'Fechas, período anterior, estados y exclusión de envíos');
checkReport($lines[1]['options'][0]['id']==='a' && $lines[1]['cents']===90000,'Descripción exacta y descuento general');
checkReport(!$lines[7]['options'] && !$lines[9]['options'],'No atribuye elecciones sin evidencia');
checkReport($lines[3]['options'][0]['nombre']==='Modelo retirado','Historial independiente del catálogo');
checkReport(!str_contains(json_encode($result),'privado') && !str_contains(json_encode($result),'precio_costo'),'Sin datos de clientes ni costos');
checkReport(!SalesReport::options([['producto_id'=>2,'nombre'=>'Kit fijo']]),'No presupone elecciones en combos cerrados');
foreach (['2026-02-30','2026-12-31','2024-01-01'] as $bad) {
    try { $products->read(['desde'=>$bad,'hasta'=>$dates['hasta']]); throw new RuntimeException('Fecha inválida aceptada'); }
    catch (InvalidArgumentException $e) {}
}
echo "OK: rangos inválidos rechazados\n";
