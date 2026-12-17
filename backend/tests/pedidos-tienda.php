<?php

declare(strict_types=1);

require __DIR__ . '/../vendor/autoload.php';

use App\Controllers\MercadoPagoController;
use App\Repositories\PedidoRepository;
use App\Services\AvisosPedidosTienda;
use App\Services\PedidosTienda;
use Slim\Psr7\Factory\ServerRequestFactory;
use Slim\Psr7\Response;

function check(bool $ok, string $label): void
{
    if (!$ok) throw new RuntimeException($label);
    echo "OK: {$label}\n";
}

$port = (int) (getenv('PEDIDOS_TEST_PORT') ?: 33306);
if ($port < 1024 || $port === 3306) throw new RuntimeException('Usá un servidor MariaDB desechable.');
$host = "127.0.0.1;port={$port}";
$name = 'pedidos_tienda_test';
$server = new PDO('mysql:host=' . $host, 'root', '', [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
$schema = file_get_contents(__DIR__ . '/../../database/schema.sql');
$schema = substr($schema, 0, strpos($schema, '-- Config costos por defecto'));
$schema = preg_replace('/\bsistema3ld\b/', $name, $schema);
$server->exec($schema);

$config = [
    'db' => ['host' => $host, 'dbname' => $name, 'user' => 'root', 'pass' => '', 'charset' => 'utf8mb4'],
    'mercadopago' => ['activo' => true, 'access_token' => 'token-fixture', 'sandbox' => true],
];
$db = new PDO('mysql:host=' . $host . ';dbname=' . $name . ';charset=utf8mb4', 'root', '', [
    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC, PDO::ATTR_EMULATE_PREPARES => false,
]);
$db->exec("ALTER TABLE pedidos ADD saldo_pendiente DECIMAL(12,2) NOT NULL DEFAULT 0,
    ADD mercadopago_preference_id VARCHAR(100), ADD mercadopago_status VARCHAR(50), ADD mercadopago_payment_id VARCHAR(100)");
$db->exec("ALTER TABLE pedido_items ADD stock_descontado TINYINT NOT NULL DEFAULT 0, ADD archivo_url VARCHAR(500)");
$db->exec("ALTER TABLE productos ADD piezas TEXT, ADD archivo_url VARCHAR(500)");
$db->exec("ALTER TABLE clientes MODIFY tipo_cliente VARCHAR(50) NOT NULL DEFAULT 'minorista'");
$db->exec(file_get_contents(__DIR__ . '/../../database/update_movimientos_stock.sql'));
$db->exec("INSERT INTO clientes (nombre, email, telefono) VALUES ('Ficha anterior', 'anterior@example.test', '2257000000')");
$cliente = (int) $db->lastInsertId();
$db->exec("INSERT INTO productos (nombre, sku, tipo, precio_venta, stock_actual, es_tienda, es_vendible)
    VALUES ('Llavero de prueba', 'CHECKOUT-TEST', 'impresion_3d', 2500, 10, 1, 1)");
$producto = (int) $db->lastInsertId();

final class CheckoutFixture extends MercadoPagoController
{
    public int $calls = 0;

    protected function crearPreferenciaRemota(array $preference, string $accessToken): array
    {
        $this->calls++;
        if ($this->calls === 1) return [502, null];
        return [201, ['id' => 'test-preference-' . $this->calls, 'sandbox_init_point' => 'https://pagos.example.test/' . $this->calls]];
    }
}

$checkout = new CheckoutFixture($db, null, $config);
$pedidoRepo = new PedidoRepository($db);
$tienda = new PedidosTienda($db);
$factory = new ServerRequestFactory();
$draft = [
    'items' => [['id' => $producto, 'quantity' => 2, 'color' => 'Estándar']],
    'envio' => ['method' => 'pickup', 'direccion' => 'Taller'],
    'expected_total' => 5000,
    'comprador' => ['nombre' => 'Nombre del checkout', 'telefono' => '2257000000', 'email' => ''],
    'notas' => "Nombre: Ana\nFoto por WhatsApp",
];
$key = bin2hex(random_bytes(32));
$request = $factory->createServerRequest('POST', '/')->withParsedBody($draft)->withHeader('X-Checkout-Key', $key);
$missingKey = $checkout->createPreference($request->withoutHeader('X-Checkout-Key'), new Response());
check($missingKey->getStatusCode() === 400, 'El checkout exige un identificador de intento');
$failed = $checkout->createPreference($request, new Response());
check($failed->getStatusCode() === 502 && (int) $db->query('SELECT COUNT(*) FROM pedidos')->fetchColumn() === 1,
    'Un error del proveedor conserva un intento con su pedido e ítems');
$retried = $checkout->createPreference($request, new Response());
$repeated = $checkout->createPreference($request, new Response());
$result = json_decode((string) $retried->getBody(), true)['data'] ?? [];
check($retried->getStatusCode() === 200 && (string) $retried->getBody() === (string) $repeated->getBody()
    && $checkout->calls === 2 && (int) $db->query('SELECT COUNT(*) FROM pedido_items')->fetchColumn() === 1,
    'Reintentar y repetir reutiliza el identificador, el renglón y el enlace');
$id = $result['pedido_id'];
$lockConnection = new PDO('mysql:host=' . $host . ';dbname=' . $name, 'root', '');
$lock = $lockConnection->prepare('SELECT GET_LOCK(?, 0)');
$lock->execute([$key]);
check((int) $lock->fetchColumn() === 1 && $checkout->createPreference($request, new Response())->getStatusCode() === 409
    && $checkout->calls === 2, 'Dos solicitudes simultáneas no generan dos preferencias');
$lockConnection = null;
unset($lock);
$modified = $request->withParsedBody(array_replace($draft, ['notas' => 'Otros datos']));
check($checkout->createPreference($modified, new Response())->getStatusCode() === 409, 'La misma clave no reemplaza los datos del cliente');
check($pedidoRepo->findById($id)['compra_tienda']['nombre'] === 'Nombre del checkout'
    && $pedidoRepo->findById($id)['compra_tienda']['email'] === ''
    && $pedidoRepo->findById($id)['compra_tienda']['notas'] === $draft['notas'],
    'La ficha guarda lo ingresado en esa compra aunque el contacto ya exista');
$pendientes = $pedidoRepo->findAll(['origen' => 'tienda', 'bandeja' => 'pendientes'], 20, 0);
check($pendientes['total'] === 1 && $tienda->pendientes()['total'] === 0, 'El intento impago no genera una alerta');

$pay = ['id' => '1234', 'external_reference' => (string) $id, 'currency_id' => 'ARS', 'transaction_amount' => 5000, 'status' => 'pending'];
$tienda->aplicarPago($pay);
check($pedidoRepo->findById($id)['estado'] === 'presupuesto' && $tienda->pendientes()['total'] === 0, 'Un pago pendiente no activa producción ni campana');
check($tienda->aplicarPago(array_replace($pay, ['status' => 'approved', 'transaction_amount' => 4999])) === null,
    'Un importe incorrecto no acredita el pedido');
$approved = array_replace($pay, ['status' => 'approved']);
check($tienda->aplicarPago($approved) !== null && $tienda->aplicarPago($approved) === null, 'La confirmación repetida acredita una sola vez');
$detail = $pedidoRepo->findById($id);
check($detail['estado'] === 'aprobado' && $detail['items'][0]['estado'] === 'aprobado'
    && (int) $db->query("SELECT stock_actual FROM productos WHERE id = {$producto}")->fetchColumn() === 8,
    'Pago aprobado y stock actualizado, artículo pendiente de producción');
$db->prepare("INSERT INTO pedido_items (pedido_id, descripcion, estado, cantidad, subtotal) VALUES (?, 'Costo de Envío: Correo', 'aprobado', 1, 100)")
    ->execute([$id]);
$fabricar = $pedidoRepo->findAllItems(['pedido_id' => $id, 'estados' => 'aprobado', 'solo_fabricacion' => 1], 50, 0);
check($fabricar['total'] === 1 && (int) $fabricar['data'][0]['producto_id'] === $producto,
    'Producción incluye el artículo del pedido web pagado y omite el cargo de envío');
$db->prepare("DELETE FROM pedido_items WHERE pedido_id = ? AND descripcion = 'Costo de Envío: Correo'")->execute([$id]);
check($tienda->pendientes()['total'] === 1 && $tienda->pendientes()['pedidos'][0]['id'] == $id, 'La campana recibe un solo pedido pagado');
$paid = $checkout->createPreference($request, new Response());
check($paid->getStatusCode() === 200 && json_decode((string) $paid->getBody(), true)['data']['init_point'] === null,
    'Un pedido acreditado no vuelve a ofrecer el pago');
$sends = 0;
$avisos = new AvisosPedidosTienda($db, [], static function () use (&$sends): bool { return ++$sends > 1; });
check(!$avisos->enviar($id) && !$avisos->enviar($id), 'Un error de correo se registra y respeta la espera del próximo intento');
$db->exec('UPDATE pedido_origen SET aviso_proximo_at = NOW() WHERE pedido_id = ' . $id);
check($avisos->enviarPendientes() === 1 && !$avisos->enviar($id) && $sends === 2, 'El reintento exitoso se registra y no se vuelve a enviar');
check($tienda->marcarAtendido($id, null) && $tienda->marcarAtendido($id, null) && $tienda->pendientes()['total'] === 0,
    'Marcar atendido reduce el contador y es idempotente');
$tienda->aplicarPago($pay);
check($pedidoRepo->findById($id)['mercadopago_status'] === 'approved', 'Un evento atrasado no revierte la acreditación');
$pedidoRepo->cambiarEstado($id, 'en_produccion', null, null);
check((int) $db->query("SELECT stock_actual FROM productos WHERE id = {$producto}")->fetchColumn() === 8
    && $pedidoRepo->findById($id)['mercadopago_status'] === 'approved', 'El estado de trabajo de un pedido pagado no restaura su stock');
$db->exec("INSERT INTO pedidos (numero_pedido, cliente_id, estado, total) VALUES ('WEB-ANTERIOR', {$cliente}, 'presupuesto', 5000)");
$legacyWeb = (int) $db->lastInsertId();
$db->exec("INSERT INTO pedidos (numero_pedido, cliente_id, estado, total) VALUES ('3LD-HISTORICO', {$cliente}, 'presupuesto', 100)");
$legacyManual = (int) $db->lastInsertId();
check($pedidoRepo->findById($legacyWeb)['origen'] === 'tienda'
    && $pedidoRepo->findById($legacyManual)['origen'] === 'sin_confirmar', 'Los orígenes históricos no se inventan ni se mezclan');
$pos = $pedidoRepo->create(['cliente_id' => $cliente, 'origen' => 'pos', 'items' => []], null);
check($pedidoRepo->findById((int) $pos['id'])['origen'] === 'pos' && $pedidoRepo->findAll(['origen' => 'local'], 20, 0)['total'] === 1
    && $pedidoRepo->findAll(['origen' => 'tienda', 'bandeja' => 'pagados'], 20, 0)['total'] === 1, 'Tienda y POS se consultan por separado');
echo "Flujo de pedidos de tienda aprobado en MariaDB aislada. Sin pagos ni correos reales.\n";
