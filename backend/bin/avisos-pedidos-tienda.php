<?php

declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require dirname(__DIR__) . '/vendor/autoload.php';
$config = require dirname(__DIR__) . '/config/config.php';
$db = (new \App\Database($config))->getConnection();
\App\Services\PedidosTienda::ensureSchema($db);
(new \App\Services\PedidosTienda($db))->reintentarInventario();
$enviados = (new \App\Services\AvisosPedidosTienda($db, $config))->enviarPendientes();
echo "Avisos aceptados por el servicio de correo: {$enviados}\n";
