<?php

declare(strict_types=1);

use App\Controllers\CuentaCorrienteController;
use App\Repositories\DashboardRepository;
use App\Repositories\PedidoRepository;
use App\Services\CuentaCorriente;
use Slim\Psr7\Factory\ServerRequestFactory;

require __DIR__ . '/../vendor/autoload.php';

function check(bool $ok, string $label): void
{
    if (!$ok) throw new RuntimeException($label);
    echo "OK: {$label}\n";
}

$port = (int) (getenv('CUENTA_TEST_PORT') ?: 33346);
if ($port < 1024 || $port === 3306) throw new RuntimeException('Usá un servidor MariaDB desechable.');
$name = 'cuenta_test_' . bin2hex(random_bytes(4));
$dsn = "mysql:host=127.0.0.1;port={$port};charset=utf8mb4";
$server = new PDO($dsn, 'root', '');
$schema = file_get_contents(__DIR__ . '/../../database/schema.sql');
$schema = substr($schema, 0, strpos($schema, '-- Config costos por defecto'));
$server->exec(preg_replace('/\bsistema3ld\b/', $name, $schema));

try {
    $db = new PDO($dsn . ';dbname=' . $name, 'root', '', [
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC, PDO::ATTR_EMULATE_PREPARES => false,
    ]);
    $db->exec('ALTER TABLE pedidos ADD mercadopago_status VARCHAR(50)');
    $db->exec('ALTER TABLE productos ADD piezas TEXT');
    $db->exec('ALTER TABLE pedido_items ADD stock_descontado TINYINT NOT NULL DEFAULT 0, ADD archivo_url VARCHAR(500)');
    $db->exec("INSERT INTO clientes (id,nombre) VALUES (1,'Cliente prueba'),(2,'Otro cliente')");
    $db->exec("INSERT INTO pedidos (id,numero_pedido,cliente_id,estado,descuento_pct,impuesto_pct,total,created_at,mercadopago_status)
        VALUES (10,'TEST-10',1,'entregado',0,0,100,'2026-01-01',NULL),
               (20,'TEST-20',1,'entregado',10,0,90,'2026-01-02',NULL),
               (30,'TEST-30',1,'aprobado',0,0,100,'2026-01-03',NULL),
               (40,'TEST-40',1,'cobrado',0,0,100,'2026-01-04',NULL),
               (50,'TEST-50',1,'entregado',0,0,100,'2026-01-05','approved'),
               (60,'TEST-60',2,'entregado',0,0,100,'2026-01-01',NULL)");
    $db->exec("INSERT INTO pedido_items (id,pedido_id,descripcion,estado,precio_unit,subtotal)
        VALUES (1,10,'Artículo viejo','entregado',100,100), (2,20,'Artículo siguiente','entregado',100,100),
               (3,30,'Vaso','aprobado',100,100), (4,40,'Cobrado histórico','cobrado',100,100),
               (5,50,'Pago online','entregado',100,100), (6,60,'Otra cuenta','entregado',100,100)");
    $cuenta = new CuentaCorriente($db);
    $repo = new PedidoRepository($db);
    check(!$cuenta->disponible(), 'La instalación existente sigue operativa antes de activar la cuenta');
    $request = (new ServerRequestFactory())->createServerRequest('GET', '/')->withAttribute('user', ['id' => 8]);
    $controller = new CuentaCorrienteController($db);
    $response = $controller->atender($request, 1, 'listar');
    check($response->getStatusCode() === 200, (string) $response->getBody());
    $cuenta->instalar();
    $estado = $cuenta->resumen(1);
    check(!$estado['activa'] && $estado['saldo_entregado'] === 19000 && $estado['saldo_por_entregar'] === 10000, 'Apertura conserva pendientes y excluye histórico cobrado y pago online');
    $cuenta->abrir(1, [1 => ['original' => 10000, 'saldo' => 8000], 2 => ['original' => 9000, 'saldo' => 9000]], 8);
    check($cuenta->resumen(1)['saldo_entregado'] === 17000, 'Se conserva el ajuste de cobranza previo');
    $pago = ['clave' => '71e785ee-f4cb-4632-a1fa-088cc50930e7', 'fecha' => '2026-12-15',
        'medio' => 'transferencia', 'importe' => 14500, 'directas' => [3 => 3500], 'automatico' => true];
    $preview = $cuenta->cobrar(1, $pago + ['preview' => true], 8);
    check($preview['aplicaciones'] === [3 => 3500, 1 => 8000, 2 => 3000], 'Pago mixto aplica el monto elegido al artículo y el saldo por antigüedad');
    check($cuenta->resumen(1)['cobros'] === [], 'La vista previa no registra movimientos');
    $pago['confirmacion'] = $preview['confirmacion'];
    $id = $cuenta->cobrar(1, $pago, 8)['id'];
    check($cuenta->cobrar(1, $pago, 8)['id'] === $id && count($cuenta->resumen(1)['cobros']) === 1, 'Reintentar no duplica un cobro');
    $estado = $cuenta->resumen(1);
    check($estado['saldo_entregado'] === 6000 && $estado['saldo_por_entregar'] === 6500, 'Saldo parcial por artículo');
    check((new DashboardRepository($db))->getKpis()['saldo_por_cobrar'] == 225, 'Inicio refleja el saldo de cuenta activa y conserva el cálculo anterior para las demás');
    check($db->query('SELECT estado FROM pedido_items WHERE id = 3')->fetchColumn() === 'aprobado', 'El pago no cambia el estado operativo');
    try {
        $repo->deleteItem(3);
        throw new RuntimeException('Se eliminó un artículo imputado');
    } catch (DomainException) {
        check(true, 'Protección contra eliminación de un artículo imputado');
    }
    try {
        $repo->cambiarEstadoItem(2, 'cobrado', null);
        throw new RuntimeException('Se pudo marcar Cobrado sin registrar un cobro');
    } catch (DomainException) {
        check(true, 'Cuenta activa usa cobros registrados en lugar de marcar el estado');
    }
    $cuenta->revertir(1, $id, 'Comprobante duplicado en el sistema anterior', 8);
    check($cuenta->resumen(1)['saldo_entregado'] === 17000, 'Reversión conserva la apertura y devuelve el saldo');
    $anticipo = ['clave' => '8b49640f-633d-4927-8fec-a073bb268784', 'fecha' => '2026-12-15', 'medio' => 'efectivo', 'importe' => 20000];
    $preview = $cuenta->cobrar(1, $anticipo + ['preview' => true], 8);
    $cuenta->cobrar(1, $anticipo + ['confirmacion' => $preview['confirmacion']], 8);
    check($cuenta->resumen(1)['a_favor'] === 20000, 'Anticipo queda disponible en cuenta');
    $repo->cambiarEstadoItem(3, 'entregado', null);
    check($cuenta->resumen(1)['saldo_entregado'] === 7000 && $cuenta->resumen(1)['a_favor'] === 0, 'La entrega aplica crédito a los pendientes más antiguos');
    check($cuenta->resumen(2)['saldo_entregado'] === 10000, 'Un cliente no puede consumir saldo de otra cuenta');

    $pos = ['cliente_id'=>2, 'origen'=>'pos', 'estado'=>'aprobado', 'impuesto_pct'=>0,
        'items'=>[['descripcion'=>'Trabajo POS a fabricar', 'cantidad'=>2, 'precio_unit'=>50]],
        'cobro_pos'=>['clave'=>'7294d4a4-1584-4865-8aed-5368ac104add','importe'=>10000,'medio'=>'efectivo']];
    $venta = $repo->create($pos, null);
    $idVenta = (int) $venta['id'];
    check($venta['estado'] === 'aprobado' && !$cuenta->activa(2), 'El POS cobra sin entregar ni abrir los saldos históricos');
    check($cuenta->resumen(2)['saldo_entregado'] === 10000 && $cuenta->resumen(2)['saldo_por_entregar'] === 0,
        'El cobro POS se aplica solo a su venta y conserva la deuda previa');
    check((int) $repo->create($pos, null)['id'] === $idVenta && count($cuenta->resumen(2)['cobros']) === 1,
        'El reintento devuelve la misma venta y el mismo cobro');
    check((new DashboardRepository($db))->getKpis()['saldo_por_cobrar'] == 170, 'El panel excluye el cobro POS de una cuenta todavía sin apertura');

    $pos['cobro_pos']['clave'] = '4b537c79-577a-4a63-969d-5f629d984a5d';
    $pos['cobro_pos']['importe'] = 12000;
    $cantidadAntes = (int) $db->query('SELECT COUNT(*) FROM pedidos')->fetchColumn();
    try {
        $repo->create($pos, null);
        throw new RuntimeException('Se aceptó un importe desactualizado');
    } catch (DomainException) {
        check((int) $db->query('SELECT COUNT(*) FROM pedidos')->fetchColumn() === $cantidadAntes,
            'Importe desactualizado revierte tanto la venta como el cobro');
    }

    $pos['cliente_id'] = 1;
    $pos['cobro_pos']['importe'] = 10000;
    $ventaActiva = $repo->create($pos, null);
    check($ventaActiva['estado'] === 'aprobado' && $cuenta->resumen(1)['saldo_entregado'] === 7000,
        'El POS guarda juntos la venta y el cobro de una cuenta activa');
    $db->exec("INSERT INTO clientes (id,nombre) VALUES (3,'Cobro automático')");
    $db->exec("INSERT INTO pedidos (id,numero_pedido,cliente_id,estado,impuesto_pct,total,fecha_entrega_real,mercadopago_status)
        VALUES (70,'FIFO-NEW',3,'entregado',0,200000,'2026-01-05',NULL),
               (80,'FIFO-OLD',3,'entregado',0,200000,'2026-01-02',NULL),
               (90,'FIFO-PENDING',3,'aprobado',0,150000,NULL,'approved'),
               (100,'FIFO-LEGACY',3,'cobrado',0,80000,NULL,NULL),
               (110,'FIFO-NO-SALE',3,'presupuesto',0,50000,NULL,NULL)");
    $db->exec("INSERT INTO pedido_items (id,pedido_id,descripcion,estado,precio_unit,subtotal)
        VALUES (70,70,'Entrega reciente','entregado',200000,200000), (80,80,'Entrega antigua','entregado',200000,200000),
               (90,90,'Pedido web pagado a fabricar','aprobado',150000,150000), (100,100,'Cobrado histórico','cobrado',80000,80000),
               (110,110,'Presupuesto','presupuesto',50000,50000)");

    $estado = $cuenta->resumen(3);
    check($estado['ventas_total'] === 63000000 && $estado['total_por_entregar'] === 15000000
        && $estado['saldo_entregado'] === 40000000, 'Resumen distingue ventas, producción por entregar y deuda entregada');

    $primero = ['clave' => 'c50bb939-8095-4c22-81a9-e5039b1b4700', 'fecha' => '2026-12-17',
        'medio' => 'transferencia', 'importe' => 28000000, 'automatico' => true, 'usar_saldos_actuales' => true];
    $vistaPrevia = $cuenta->cobrar(3, $primero + ['preview' => true], 8);
    check($vistaPrevia['aplicaciones'] === [80 => 20000000, 70 => 8000000]
        && $vistaPrevia['orden_imputacion'] === [80, 70] && !$cuenta->activa(3) && $cuenta->resumen(3)['cobros'] === [],
        'La vista previa de $280.000 aplica por fecha de entrega, sin activar ni cobrar');

    try {
        $cuenta->cobrar(3, $primero + ['confirmacion' => 'incorrecta'], 8);
        throw new RuntimeException('Se aceptó una confirmación inválida');
    } catch (DomainException) {
        check(!$cuenta->activa(3), 'Una confirmación inválida no activa la cuenta');
    }
    $db->exec("UPDATE pedido_items SET subtotal = 210000 WHERE id = 70");
    try {
        $cuenta->cobrar(3, $primero + ['confirmacion' => $vistaPrevia['confirmacion']], 8);
        throw new RuntimeException('Se aceptó un saldo inicial que cambió');
    } catch (DomainException) {
        check(!$cuenta->activa(3), 'Un cambio de saldo invalida la apertura aunque no cambie el reparto');
    }

    $vistaPrevia = $cuenta->cobrar(3, $primero + ['preview' => true], 8);
    $confirmado = $primero + ['confirmacion' => $vistaPrevia['confirmacion']];
    $nuevoCobro = $cuenta->cobrar(3, $confirmado, 8)['id'];
    $estado = $cuenta->resumen(3);
    check($estado['activa'] && $estado['saldo_entregado'] === 13000000 && $estado['a_favor'] === 0
        && $cuenta->cobrar(3, $confirmado, 8)['id'] === $nuevoCobro && count($estado['cobros']) === 1,
        'La primera confirmación abre y cobra en una sola operación, con saldo parcial y sin duplicar');

    $segundo = array_replace($primero, ['clave' => '137d340d-bee9-43a0-9684-3c562064c5e6', 'importe' => 16000000, 'usar_saldos_actuales' => false]);
    $vistaPrevia = $cuenta->cobrar(3, $segundo + ['preview' => true], 8);
    check($vistaPrevia['aplicaciones'] === [70 => 13000000] && $vistaPrevia['a_favor'] === 3000000,
        'Si el importe supera la deuda entregada, el excedente queda a favor');

    $db->exec("ALTER TABLE productos ADD archivo_url VARCHAR(500)");
    $filtro = ['cliente_ids' => '3', 'listado_cobranza' => '1', 'ocultar_cobrados' => '1'];
    $porItem = $repo->findAllItems($filtro, 1, 0);
    $porPedido = $repo->findAll($filtro, 1, 0);
    check($porItem['total'] === 3 && $porPedido['total'] === 3 && count($porItem['data']) === 1
        && $porItem['saldo_entregado'] === 13000000 && $porPedido['saldo_entregado'] === 13000000,
        'Ocultar cobrados filtra antes de paginar y suma el saldo entregado en ambas vistas');

    $visibles = array_column($repo->findAllItems($filtro, 30, 0)['data'], null, 'id');
    check(isset($visibles[70], $visibles[90], $visibles[110])
        && $visibles[70]['cobranza']['estado'] === 'parcial' && $visibles[90]['cobranza']['estado'] === 'cobrado',
        'Se ven el pago parcial y el prepago web por entregar');
    $entregados = $repo->findAllItems(['estados'=>'entregado', 'cliente_ids'=>'3', 'listado_cobranza'=>'1'], 30, 0);
    $historico = array_column($entregados['data'], null, 'id')[100];
    check($historico['estado'] === 'cobrado' && $historico['estado_operativo'] === 'entregado'
        && $historico['cobranza']['estado'] === 'cobrado', 'El cobro histórico local aparece con entrega y cobro separados');

    $db->exec("INSERT INTO pedido_items (pedido_id,descripcion,estado,precio_unit,subtotal)
        VALUES (80,'Artículo adicional por entregar','aprobado',500,500)");
    $mixto = array_column($repo->findAll($filtro, 30, 0)['data'], null, 'id');
    check(isset($mixto[80]) && $mixto[80]['saldo_entregado'] === 0,
        'El pedido mixto sigue visible mientras quede un artículo por entregar');

    $db->exec("UPDATE pedidos SET estado = 'cobrado' WHERE id = 90");
    $db->exec("UPDATE pedido_items SET estado = 'cobrado' WHERE id = 90");
    $web = array_column($repo->findAllItems($filtro, 30, 0)['data'], null, 'id')[90];
    check($web['estado_operativo'] === 'aprobado' && $web['cobranza']['estado'] === 'cobrado',
        'Un cobro histórico web sin fecha de entrega sigue pendiente de trabajo');
} finally {
    $server->exec('DROP DATABASE ' . $name);
}
