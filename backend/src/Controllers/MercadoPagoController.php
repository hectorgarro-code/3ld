<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Helpers\Response;
use App\Helpers\ReceiptAccess;
use App\Services\CheckoutQuote;
use App\Services\PedidosTienda;
use App\Services\AvisosPedidosTienda;
use PDO;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use App\Services\MetaCapiService;
use App\Services\StockVenta;
use Throwable;

class MercadoPagoController
{
    private const ESTADOS_CON_PAGO = ['approved', 'pending', 'in_process', 'authorized', 'refunded', 'charged_back', 'in_mediation'];

    private PDO $db;
    private string $configFile;
    private ?MetaCapiService $metaCapiService;
    private array $config;

    public function __construct(PDO $db, ?MetaCapiService $metaCapiService = null, array $config = [])
    {
        $this->db = $db;
        $this->metaCapiService = $metaCapiService;
        $this->config = !empty($config) ? $config : (file_exists(__DIR__ . '/../../config/config.php') ? (require __DIR__ . '/../../config/config.php') : []);
        $this->configFile = __DIR__ . '/../../config/mercadopago.json';
    }

    private function getStoredConfig(): array
    {
        if (file_exists($this->configFile)) {
            $data = json_decode((string)file_get_contents($this->configFile), true);
            if (is_array($data) && !empty($data['access_token'])) {
                return $data;
            }
        }

        // Fallback a configuración general/local (config.php / config.local.php)
        $mp = $this->config['mercadopago'] ?? [];
        if (!empty($mp['access_token'])) {
            return [
                'activo'       => !empty($mp['activo']),
                'access_token' => (string)$mp['access_token'],
                'public_key'   => (string)($mp['public_key'] ?? ''),
                'sandbox'      => !empty($mp['sandbox']),
            ];
        }

        return [
            'activo'        => false,
            'access_token'  => '',
            'public_key'    => '',
            'sandbox'       => false,
        ];
    }

    /**
     * GET /api/v1/config/mercadopago (Admin)
     */
    public function getConfig(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $cfg = $this->getStoredConfig();
        $token = $cfg['access_token'] ?? '';
        $maskedToken = '';
        if (!empty($token)) {
            $len = strlen($token);
            $maskedToken = $len > 12 ? substr($token, 0, 8) . str_repeat('*', $len - 12) . substr($token, -4) : '********';
        }

        return Response::success([
            'activo'        => !empty($cfg['activo']),
            'has_token'     => !empty($token),
            'masked_token'  => $maskedToken,
            'public_key'    => $cfg['public_key'] ?? '',
            'sandbox'       => !empty($cfg['sandbox']),
        ]);
    }

    /**
     * POST /api/v1/config/mercadopago (Admin)
     */
    public function saveConfig(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        try {
            $body = (array) $request->getParsedBody();
            $current = $this->getStoredConfig();

            $token = trim((string)($body['access_token'] ?? ''));
            // Si el token enviado contiene asteriscos o está vacío pero ya existía uno, preservar el actual
            if (empty($token) || str_contains($token, '*')) {
                $token = $current['access_token'] ?? '';
            }

            $newConfig = [
                'activo'       => !empty($body['activo']),
                'access_token' => $token,
                'public_key'   => trim((string)($body['public_key'] ?? '')),
                'sandbox'      => !empty($body['sandbox']),
                'updated_at'   => date('Y-m-d H:i:s'),
            ];

            $dir = dirname($this->configFile);
            if (!is_dir($dir)) {
                @mkdir($dir, 0775, true);
            }

            file_put_contents($this->configFile, json_encode($newConfig, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));

            return Response::success([
                'message' => 'Configuración de Mercado Pago guardada correctamente',
                'activo'  => $newConfig['activo'],
                'sandbox' => $newConfig['sandbox'],
            ]);
        } catch (Throwable $e) {
            return Response::error('Error al guardar configuración: ' . $e->getMessage(), 500);
        }
    }

    /**
     * POST /api/v1/config/mercadopago/test (Admin)
     */
    public function testConnection(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        try {
            $body = (array) $request->getParsedBody();
            $cfg = $this->getStoredConfig();

            $token = trim((string)($body['access_token'] ?? ''));
            if (empty($token) || str_contains($token, '*')) {
                $token = $cfg['access_token'] ?? '';
            }

            if (empty($token)) {
                return Response::error('No se ha proporcionado un Access Token de Mercado Pago.', 400);
            }

            $ch = curl_init('https://api.mercadopago.com/users/me');
            curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
            curl_setopt($ch, CURLOPT_HTTPHEADER, [
                'Authorization: Bearer ' . $token,
                'Content-Type: application/json',
            ]);
            curl_setopt($ch, CURLOPT_TIMEOUT, 10);
            $res = curl_exec($ch);
            $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
            curl_close($ch);

            if ($httpCode === 200 && $res) {
                $data = json_decode($res, true);
                return Response::success([
                    'connected' => true,
                    'nickname'  => $data['nickname'] ?? 'Vendedor Mercado Pago',
                    'site_id'   => $data['site_id'] ?? 'MLA',
                    'email'     => $data['email'] ?? '',
                ]);
            }

            return Response::error('El Access Token no es válido o fue revocado por Mercado Pago (Código HTTP ' . $httpCode . ').', 400);
        } catch (Throwable $e) {
            return Response::error('Error al probar conexión: ' . $e->getMessage(), 500);
        }
    }

    /**
     * GET /api/v1/tienda/mercadopago/status (Público)
     */
    public function getPublicStatus(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $cfg = $this->getStoredConfig();
        $isConfigured = !empty($cfg['activo']) && !empty($cfg['access_token']);

        try {
            PedidosTienda::ensureSchema($this->db);
            (new AvisosPedidosTienda($this->db, $this->config))->reintentarAlTerminarSolicitud();
        } catch (Throwable $e) {
            error_log('3LD: no se pudo verificar la cola de correo del taller.');
        }
        return Response::success([
            'enabled'    => $isConfigured,
            'public_key' => $isConfigured ? ($cfg['public_key'] ?? '') : '',
            'sandbox'    => !empty($cfg['sandbox']),
        ]);
    }

    /**
     * POST /api/v1/tienda/mercadopago/crear-preferencia (Público)
     */
    public function quoteCheckout(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        try {
            $body = (array)$request->getParsedBody();
            return Response::success((new CheckoutQuote($this->db))->calculate((array)($body['items'] ?? []), (array)($body['envio'] ?? []), false))
                ->withHeader('Cache-Control', 'no-store');
        } catch (\InvalidArgumentException $e) {
            return Response::error($e->getMessage(), 400);
        } catch (\RuntimeException $e) {
            return Response::error('No se pudo obtener una tarifa de Correo Argentino. Intentá nuevamente o consultanos por WhatsApp.', 502);
        } catch (Throwable $e) {
            return Response::error('No se pudo cotizar el carrito. Intentá nuevamente.', 500);
        }
    }

    public function createPreference(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $lockName = null;
        try {
            $cfg = $this->getStoredConfig();
            if (empty($cfg['activo']) || empty($cfg['access_token'])) {
                return Response::error('El cobro con Mercado Pago no está activo en este momento.', 400);
            }

            $body = (array) $request->getParsedBody();
            $checkoutKey = strtolower($request->getHeaderLine('X-Checkout-Key'));
            if (!preg_match('/^[a-f0-9]{64}$/D', $checkoutKey)) {
                return Response::error('Actualizá la página y volvé a abrir el carrito para iniciar el pago.', 400);
            }
            $items = (array) ($body['items'] ?? []);
            if (empty($items)) {
                return Response::error('El carrito está vacío.', 400);
            }

            $comprador = (array) ($body['comprador'] ?? []);
            $envio = (array) ($body['envio'] ?? []);
            try {
                $quote = (new CheckoutQuote($this->db))->calculate($items, $envio);
            } catch (\InvalidArgumentException $e) {
                return Response::error($e->getMessage(), 400);
            } catch (\RuntimeException $e) {
                return Response::error('No se pudo verificar la tarifa de Correo Argentino. Volvé a cotizar antes de pagar.', 502);
            }
            // El cliente confirma una cotización previa. No crear nada si cambió.
            $expected = $body['expected_total'] ?? null;
            if (!is_numeric($expected) || (int)round((float)$expected * 100) !== (int)round($quote['total'] * 100)) {
                return Response::error('El precio cambió. Revisá el carrito antes de volver a pagar.', 409);
            }
            $validatedItems = $quote['items'];
            $subtotal = $quote['subtotal'];
            $costoEnvio = $quote['shipping']['cost'];
            $envio['tipo'] = $quote['shipping']['service'];
            if ($quote['shipping']['provider'] !== 'pickup') {
                $envio['direccion'] = trim((string) $envio['direccion']) . ' · CP ' . trim((string) $envio['postal_code']);
            }
            $notas = trim((string)($body['notas'] ?? ''));

            $nombreComprador = trim((string)($comprador['nombre'] ?? 'Cliente Tienda Online'));
            if (empty($nombreComprador)) {
                $nombreComprador = 'Cliente Tienda Online';
            }
            $emailComprador = trim((string)($comprador['email'] ?? ''));
            $telComprador = trim((string)($comprador['telefono'] ?? ''));
            $dirComprador = trim((string)($comprador['direccion'] ?? ''));

            if (trim((string) ($comprador['nombre'] ?? '')) === '' || $telComprador === '') {
                return Response::error('Ingresá tu nombre y teléfono para continuar.', 422);
            }
            if (mb_strlen($nombreComprador) > 150 || mb_strlen($telComprador) > 30 || mb_strlen($emailComprador) > 180
                || ($emailComprador !== '' && !filter_var($emailComprador, FILTER_VALIDATE_EMAIL))) {
                return Response::error('Revisá el nombre, el teléfono y el email ingresados.', 422);
            }
            $compra = [
                'nombre' => $nombreComprador, 'telefono' => $telComprador, 'email' => $emailComprador,
                'entrega' => $envio['tipo'], 'direccion' => trim((string) ($envio['direccion'] ?? '')),
                'cp' => trim((string) ($envio['postal_code'] ?? '')), 'notas' => $notas,
                'costo_envio' => $costoEnvio,
            ];
            if ($compra['cp'] !== '') {
                $compra['direccion'] = trim((string) ($body['envio']['direccion'] ?? ''));
            }
            $total = $subtotal + $costoEnvio;
            $checkoutHash = hash('sha256', json_encode([
                $compra, $total, array_map(static fn(array $item) => [
                    $item['prod_id'], $item['quantity'], $item['unit_price'], $item['color'], $item['selected_piece_ids'],
                ], $validatedItems),
            ], JSON_THROW_ON_ERROR));

            PedidosTienda::ensureSchema($this->db);
            $tienda = new PedidosTienda($this->db);
            $lock = $this->db->prepare('SELECT GET_LOCK(?, 3)');
            $lock->execute([$checkoutKey]);
            if ((int) $lock->fetchColumn() !== 1) {
                return Response::error('Estamos preparando este pago. Volvé a intentar en unos segundos.', 409);
            }
            $lockName = $checkoutKey;
            $existing = $tienda->checkout($checkoutKey);
            if ($existing && !hash_equals($existing['checkout_hash'], $checkoutHash)) {
                return Response::error('El contenido de este intento cambió. Revisá el carrito antes de continuar.', 409);
            }
            if (($existing['estado'] ?? '') === 'anulado') {
                return Response::error('Este pedido fue anulado. Consultanos antes de pagar.', 409);
            }
            $solicitudStock = array_map(static fn(array $item): array => [
                'producto_id' => $item['prod_id'], 'cantidad' => $item['quantity'],
            ], $validatedItems);
            $stock = new StockVenta($this->db);
            $this->db->beginTransaction();
            $esReventa = !in_array($existing['mercadopago_status'] ?? null, self::ESTADOS_CON_PAGO, true)
                && $stock->validar($solicitudStock, (int) ($existing['id'] ?? 0));
            $inicio = (int) $this->db->query('SELECT UNIX_TIMESTAMP()')->fetchColumn();
            if ($existing) $inicio = (int) $existing['inicio_checkout'];
            $vencimiento = $inicio + StockVenta::VIGENCIA_CHECKOUT * 60;
            if ($esReventa && time() >= $vencimiento) {
                $this->db->rollBack();
                return Response::error('Venció la reserva de stock. Confirmá el carrito para iniciar un pago nuevo.', 409, ['code' => 'reserva_vencida']);
            }
            if ($existing && !empty($existing['pago_url'])) {
                $this->db->commit();
                return $this->checkoutResponse(
                    (int) $existing['id'], $existing['numero_pedido'], $existing['mercadopago_preference_id'],
                    $existing['pago_url'], $existing['mercadopago_status']
                );
            }
            if ($existing) {
                $pedidoId = (int) $existing['id'];
                $numeroPedido = $existing['numero_pedido'];
                $this->db->commit();
            } else {
                $clienteId = null;
                if (!empty($emailComprador)) {
                    $stmtC = $this->db->prepare("SELECT id FROM clientes WHERE email = ? AND activo = 1 LIMIT 1");
                    $stmtC->execute([$emailComprador]);
                    $clienteId = $stmtC->fetchColumn() ?: null;
                }

                if (!$clienteId && !empty($telComprador)) {
                    $stmtC = $this->db->prepare("SELECT id FROM clientes WHERE telefono = ? AND activo = 1 LIMIT 1");
                    $stmtC->execute([$telComprador]);
                    $clienteId = $stmtC->fetchColumn() ?: null;
                }

                if ($clienteId) {
                    $stmtUpdC = $this->db->prepare(
                        "UPDATE clientes SET
                            nombre = IF(nombre = '' OR nombre = 'Cliente Tienda Online', ?, nombre),
                            telefono = IF(telefono IS NULL OR telefono = '', ?, telefono),
                            direccion = IF(direccion IS NULL OR direccion = '', ?, direccion),
                            updated_at = NOW()
                         WHERE id = ?"
                    );
                    $stmtUpdC->execute([
                        $nombreComprador,
                        !empty($telComprador) ? $telComprador : null,
                        !empty($dirComprador) ? $dirComprador : null,
                        $clienteId,
                    ]);
                } else {
                    $stmtNew = $this->db->prepare(
                        "INSERT INTO clientes (nombre, email, telefono, direccion, tipo_cliente, notas, activo, created_at, updated_at)
                         VALUES (?, ?, ?, ?, 'minorista', 'Registrado desde Checkout Tienda Web', 1, NOW(), NOW())"
                    );
                    $stmtNew->execute([
                        $nombreComprador,
                        !empty($emailComprador) ? $emailComprador : null,
                        !empty($telComprador) ? $telComprador : null,
                        !empty($dirComprador) ? $dirComprador : null,
                    ]);
                    $clienteId = (int)$this->db->lastInsertId();
                }

                // Generar número de pedido único
                $numeroPedido = 'WEB-' . date('ymd') . '-' . strtoupper(bin2hex(random_bytes(4)));

                $stmtPed = $this->db->prepare(
                    "INSERT INTO pedidos (numero_pedido, cliente_id, estado, subtotal, total, saldo_pendiente, notas, created_at, updated_at)
                     VALUES (?, ?, 'presupuesto', ?, ?, ?, ?, NOW(), NOW())"
                );
                $notasPedido = "Pedido Tienda Online\nComprador: {$nombreComprador}\nTel: {$telComprador}\nEmail: {$emailComprador}\nEnvío: " . ($envio['tipo'] ?? 'A coordinar') . " (" . ($envio['direccion'] ?? '') . ")\n" . $notas;
                $stmtPed->execute([$numeroPedido, $clienteId, $subtotal, $total, $total, trim($notasPedido)]);
                $pedidoId = (int)$this->db->lastInsertId();

                // Insertar items de pedido con precios verificados
                $stmtItem = $this->db->prepare(
                    "INSERT INTO pedido_items (pedido_id, producto_id, descripcion, cantidad, precio_unit, subtotal, notas, estado, created_at)
                     VALUES (?, ?, ?, ?, ?, ?, ?, 'presupuesto', NOW())"
                );
                foreach ($validatedItems as $vIt) {
                    $itQty = (float)$vIt['quantity'];
                    $itPrice = (float)$vIt['unit_price'];
                    $itSub = $vIt['line_total'] ?? $itQty * $itPrice;
                    $desc = $vIt['title'] . (!empty($vIt['color']) ? " (Color: {$vIt['color']})" : '');

                    $stmtItem->execute([$pedidoId, $vIt['prod_id'], mb_substr($desc, 0, 300), $itQty, $itPrice, $itSub, $vIt['color'] ?? null]);
                    if (!empty($vIt['variantes'])) {
                        $compra['variantes'][(int)$this->db->lastInsertId()] = [
                            'producto' => $vIt['prod_id'], 'piezas' => $vIt['variantes'],
                        ];
                    }
                }

                if ($costoEnvio > 0) {
                    $stmtItem->execute([
                        $pedidoId,
                        null,
                        'Costo de Envío: ' . ($envio['tipo'] ?? 'Correo / Andreani'),
                        1,
                        $costoEnvio,
                        $costoEnvio,
                        'Destino: ' . ($envio['direccion'] ?? ''),
                    ]);
                }
                $tienda->registrar($pedidoId, 'tienda', $checkoutKey, $checkoutHash, $compra);
                $this->db->commit();
            }

            // 3. Armar preferencia de Mercado Pago con precios verificados
            $mpItems = [];
            foreach ($validatedItems as $vIt) {
                $title = trim($vIt['title']);
                if (!empty($vIt['color'])) {
                    $title .= " [{$vIt['color']}]";
                }
                // A line may contain an indivisible cent. Charge its exact total once.
                if (isset($vIt['line_total'])) {
                    $title = $vIt['quantity'] . ' × ' . $title;
                    $vIt['quantity'] = 1;
                    $vIt['unit_price'] = $vIt['line_total'];
                }
                $mpItems[] = [
                    'id'          => $vIt['id'],
                    'title'       => substr($title, 0, 250),
                    'quantity'    => $vIt['quantity'],
                    'currency_id' => 'ARS',
                    'unit_price'  => $vIt['unit_price'],
                    'picture_url' => !empty($vIt['image']) ? (string)$vIt['image'] : null,
                ];
            }

            if ($costoEnvio > 0) {
                $mpItems[] = [
                    'id'          => 'shipping_cost',
                    'title'       => 'Envío ' . ($envio['tipo'] ?? 'Correo Argentino'),
                    'quantity'    => 1,
                    'currency_id' => 'ARS',
                    'unit_price'  => $costoEnvio,
                ];
            }

            // URLs de retorno
            $origin = 'https://3ld.com.ar';
            $requestOrigin = $request->getHeaderLine('Origin');
            if (in_array($requestOrigin, ['https://3ld.com.ar', 'https://www.3ld.com.ar', 'https://sistema.3ld.com.ar'], true)) {
                $origin = $requestOrigin;
            }

            $cleanPhone = preg_replace('/\D/', '', $telComprador);
            $payerEmail = filter_var($emailComprador, FILTER_VALIDATE_EMAIL) ? $emailComprador : '3lddidacticos@gmail.com';

            $payerData = [
                'name'  => !empty($nombreComprador) ? $nombreComprador : 'Cliente Tienda',
                'email' => $payerEmail,
            ];
            if (!empty($cleanPhone)) {
                $payerData['phone'] = ['number' => $cleanPhone];
            }
            if (!empty($dirComprador)) {
                $payerData['address'] = ['street_name' => $dirComprador];
            }

            $preferenceData = [
                'items'               => $mpItems,
                'payer'               => $payerData,
                'back_urls'           => [
                    'success' => "{$origin}/tienda?mp_status=approved&pedido={$numeroPedido}",
                    'pending' => "{$origin}/tienda?mp_status=pending&pedido={$numeroPedido}",
                    'failure' => "{$origin}/tienda?mp_status=failure&pedido={$numeroPedido}",
                ],
                'external_reference'  => (string)$pedidoId,
                'statement_descriptor'=> '3LD IMPRESION 3D',
                'notification_url'    => "https://3ld.com.ar/api/v1/mercadopago/webhook",
            ];

            if ($esReventa) {
                $preferenceData['expires'] = true;
                $preferenceData['expiration_date_from'] = gmdate('c', $inicio);
                $preferenceData['expiration_date_to'] = gmdate('c', $vencimiento);
                $preferenceData['date_of_expiration'] = gmdate('c', $vencimiento);
            }
            if (empty($cfg['sandbox'])) {
                $preferenceData['auto_return'] = 'approved';
            }

            // 4. Llamar a la API de Mercado Pago
            [$httpCode, $prefData] = $this->crearPreferenciaRemota($preferenceData, (string) $cfg['access_token']);
            if (in_array($httpCode, [200, 201], true) && is_array($prefData)) {
                $prefId = $prefData['id'] ?? '';
                $initPoint = !empty($cfg['sandbox']) ? ($prefData['sandbox_init_point'] ?? $prefData['init_point']) : ($prefData['init_point'] ?? '');

                if ($prefId === '' || !str_starts_with($initPoint, 'https://')) {
                    return Response::error('Mercado Pago todavía no devolvió un enlace de pago. Volvé a intentar.', 502);
                }
                $tienda->guardarPreferencia($pedidoId, $prefId, $initPoint);

                // Atribución privada, separada del procesamiento y aprobación del pago.
                if (!$request->getHeaderLine('Authorization')) {
                    try { (new \App\Services\CartFunnel($this->db))->linkCheckout((int)$pedidoId,$body['analytics'] ?? null); }
                    catch (\Throwable $e) { error_log('3LD: atribución de checkout no disponible; el pago continúa.'); }
                }

                return $this->checkoutResponse($pedidoId, $numeroPedido, $prefId, $initPoint, null);
            }

            error_log('3LD: Mercado Pago no creó la preferencia (HTTP ' . $httpCode . ') para pedido ' . $pedidoId);
            return Response::error('No se pudo abrir Mercado Pago. Podés reintentar con el mismo pedido.', 502);
        } catch (\DomainException $e) {
            if ($this->db->inTransaction()) $this->db->rollBack();
            return Response::error($e->getMessage(), 409);
        } catch (Throwable $e) {
            if ($this->db->inTransaction()) $this->db->rollBack();
            error_log('3LD: no se pudo preparar el checkout de Mercado Pago.');
            return Response::error('No se pudo preparar el pago. Volvé a intentar.', 500);
        } finally {
            if ($lockName !== null) {
                $release = $this->db->prepare('SELECT RELEASE_LOCK(?)');
                $release->execute([$lockName]);
            }
        }
    }

    protected function crearPreferenciaRemota(array $preference, string $accessToken): array
    {
        $ch = curl_init('https://api.mercadopago.com/checkout/preferences');
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => json_encode($preference, JSON_THROW_ON_ERROR),
            CURLOPT_HTTPHEADER => ['Authorization: Bearer ' . $accessToken, 'Content-Type: application/json'],
            CURLOPT_TIMEOUT => 15,
        ]);
        $result = curl_exec($ch);
        $code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);
        return [$code, is_string($result) ? json_decode($result, true) : null];
    }

    private function checkoutResponse(int $id, string $numero, string $preference, string $url, ?string $status): ResponseInterface
    {
        $hasPayment = in_array($status, self::ESTADOS_CON_PAGO, true);
        return Response::success([
            'preference_id' => $preference,
            'init_point' => $hasPayment ? null : $url,
            'estado_pago' => $status,
            'pedido_id' => $id,
            'receipt_token' => ReceiptAccess::token($id, $preference),
            'numero_pedido' => $numero,
        ])->withHeader('Cache-Control', 'private, no-store');
    }

    /**
     * GET /api/v1/tienda/pedido/{numero} (Público)
     * Obtener comprobante de pedido para el comprador
     */
    public function getPedidoPublico(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        try {
            $numero = trim((string)($args['numero'] ?? ''));
            if (empty($numero)) {
                return Response::error('Número de pedido requerido', 400);
            }

            PedidosTienda::ensureSchema($this->db);
            $stmt = $this->db->prepare(
                "SELECT p.id, p.numero_pedido, p.estado, p.subtotal, p.total, p.saldo_pendiente,
                        p.notas, p.created_at, p.mercadopago_status, p.mercadopago_preference_id,
                        o.compra, c.nombre AS cliente_nombre, c.telefono AS cliente_telefono, c.email AS cliente_email, c.direccion AS cliente_direccion
                 FROM pedidos p
                 LEFT JOIN clientes c ON c.id = p.cliente_id
                 LEFT JOIN pedido_origen o ON o.pedido_id = p.id
                 WHERE p.numero_pedido = ? OR p.id = ?
                 LIMIT 1"
            );
            $stmt->execute([$numero, is_numeric($numero) ? (int)$numero : 0]);
            $pedido = $stmt->fetch(PDO::FETCH_ASSOC);

            $receiptToken = trim($request->getHeaderLine('X-Receipt-Token'));
            if (!$pedido || !ReceiptAccess::allows(
                (int)$pedido['id'], (string)($pedido['mercadopago_preference_id'] ?? ''), $receiptToken
            )) {
                return Response::error('Comprobante no disponible. Volvé desde el checkout original o consultá al taller.', 404);
            }
            $compra = PedidosTienda::ficha($pedido);
            unset($pedido['mercadopago_preference_id'], $pedido['compra']);

            // Items
            $stmtItems = $this->db->prepare(
                "SELECT pi.id, pi.producto_id, pi.descripcion, pi.cantidad, pi.precio_unit, pi.subtotal, pi.notas
                 FROM pedido_items pi
                 WHERE pi.pedido_id = ?
                 ORDER BY pi.id ASC"
            );
            $stmtItems->execute([$pedido['id']]);
            $items = $stmtItems->fetchAll(PDO::FETCH_ASSOC) ?: [];

            $costoEnvio = 0.0;
            $itemsFiltered = [];
            $entregaTipo = 'Retiro en Taller (Salta 3169, San Bernardo)';
            $entregaDireccion = 'Salta 3169, San Bernardo del Tuyú';

            foreach ($items as $it) {
                if (str_starts_with($it['descripcion'] ?? '', 'Costo de Envío:')) {
                    $costoEnvio = (float)$it['subtotal'];
                    $entregaTipo = str_replace('Costo de Envío: ', '', $it['descripcion']);
                    $entregaDireccion = str_replace('Destino: ', '', $it['notas'] ?? '');
                } else {
                    $itemsFiltered[] = $it;
                }
            }

            if (!empty($compra['entrega'])) $entregaTipo = $compra['entrega'];
            if (!empty($compra['direccion'])) {
                $entregaDireccion = $compra['direccion'] . (!empty($compra['cp']) ? ' · CP ' . $compra['cp'] : '');
            }

            $pedido['numero'] = $pedido['numero_pedido'];
            $pedido['fecha'] = $pedido['created_at'];
            $pedido['costo_envio'] = $costoEnvio;
            $pedido['entrega_tipo'] = $entregaTipo;
            $pedido['entrega_direccion'] = $entregaDireccion;
            $pedido['items'] = $itemsFiltered;
            $pedido['cliente'] = [
                'nombre'    => $compra['nombre'] ?? ($pedido['cliente_nombre'] ?: 'Consumidor Final'),
                'email'     => $compra['email'] ?? ($pedido['cliente_email'] ?: ''),
                'telefono'  => $compra['telefono'] ?? ($pedido['cliente_telefono'] ?: ''),
                'direccion' => $compra['direccion'] ?? ($pedido['cliente_direccion'] ?: ''),
            ];

            return Response::success($pedido)->withHeader('Cache-Control', 'private, no-store');
        } catch (Throwable $e) {
            return Response::error('Error al obtener pedido: ' . $e->getMessage(), 500);
        }
    }

    /** Consulta a Mercado Pago antes de acreditar la operación. */
    public function webhook(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        try {
            $params = $request->getQueryParams();
            $body = (array) $request->getParsedBody();
            $type = (string) ($params['type'] ?? $params['topic'] ?? $body['type'] ?? $body['action'] ?? '');
            if ($type !== '' && $type !== 'payment' && !str_starts_with($type, 'payment.')) {
                return Response::success(['status' => 'ignored']);
            }
            $paymentId = $params['data_id'] ?? $params['data']['id'] ?? $params['id'] ?? $body['data']['id'] ?? $body['id'] ?? null;
            if (!$paymentId && preg_match('~/payments/([0-9]+)$~', (string) ($body['resource'] ?? ''), $match)) {
                $paymentId = $match[1];
            }
            if ((!is_int($paymentId) && !is_string($paymentId)) || !ctype_digit((string) $paymentId)) {
                return Response::success(['status' => 'ignored']);
            }
            $cfg = $this->getStoredConfig();
            if (empty($cfg['access_token'])) return Response::error('Mercado Pago no está disponible.', 503);

            $ch = curl_init("https://api.mercadopago.com/v1/payments/{$paymentId}");
            curl_setopt_array($ch, [
                CURLOPT_RETURNTRANSFER => true,
                CURLOPT_HTTPHEADER => ['Authorization: Bearer ' . $cfg['access_token'], 'Accept: application/json'],
                CURLOPT_TIMEOUT => 10,
            ]);
            $result = curl_exec($ch);
            $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
            curl_close($ch);
            if ($httpCode === 404) return Response::success(['status' => 'ignored']);
            if ($httpCode !== 200 || !$result) return Response::error('No se pudo consultar el pago.', 503);
            $pago = json_decode($result, true, 512, JSON_THROW_ON_ERROR);
            if (!is_array($pago) || (string) ($pago['id'] ?? '') !== (string) $paymentId) {
                return Response::error('La respuesta del pago no coincide.', 503);
            }
            PedidosTienda::ensureSchema($this->db);
            $pedido = (new PedidosTienda($this->db))->aplicarPago($pago);
            if ($pedido) $this->notificarAcreditacion($pedido);
            return Response::success(['status' => 'ok']);
        } catch (Throwable $e) {
            error_log('3LD: no se pudo registrar una actualización de Mercado Pago.');
            return Response::error('No se pudo registrar la actualización de pago.', 503);
        }
    }

    private function notificarAcreditacion(array $pedido): void
    {
        $id = (int) $pedido['id'];
        try {
            (new AvisosPedidosTienda($this->db, $this->config))->enviar($id);
        } catch (Throwable $e) {
            error_log('3LD: quedó en cola el aviso para el pedido ' . $id);
        }

        $compra = PedidosTienda::ficha($pedido);
        $email = $compra['email'] ?? $pedido['cliente_email'] ?? '';
        $nombre = $compra['nombre'] ?? $pedido['cliente_nombre'] ?? 'Cliente';
        $numero = $pedido['numero_pedido'];
        $total = number_format((float) $pedido['total'], 2, ',', '.');
        if ($email !== '') {
            try {
                AvisosPedidosTienda::enviarCorreo($email, "Pago acreditado - Pedido {$numero} - 3LD",
                    "Hola {$nombre}, Mercado Pago acreditó tu pago de \${$total} para el pedido {$numero}.\n"
                    . "Conservá este número para consultar por tu compra.\n", $this->config);
            } catch (Throwable $e) {
                error_log('3LD: no se pudo enviar el comprobante por correo para el pedido ' . $id);
            }
        }

        if (!$this->metaCapiService || !$this->metaCapiService->isConfigured()) return;
        try {
            $stmt = $this->db->prepare("SELECT producto_id, descripcion, cantidad, precio_unit, subtotal
                FROM pedido_items WHERE pedido_id = ? AND estado <> 'anulado' AND descripcion NOT LIKE 'Costo de Envío:%'");
            $stmt->execute([$id]);
            $this->metaCapiService->sendPurchaseEvent(
                ['id' => $id, 'mercadopago_status' => 'approved', 'numero_pedido' => $numero, 'total' => (float) $pedido['total']],
                $stmt->fetchAll(PDO::FETCH_ASSOC),
                ['email' => $email, 'telefono' => $compra['telefono'] ?? $pedido['cliente_telefono'], 'nombre' => $nombre],
                null,
                null
            );
        } catch (Throwable $e) {
            error_log('3LD: no se pudo enviar la medición del pedido ' . $id);
        }
    }
}
