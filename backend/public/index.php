<?php

declare(strict_types=1);

if (PHP_SAPI === 'cli-server') {
    $url  = parse_url($_SERVER['REQUEST_URI']);
    $file = __DIR__ . $url['path'];
    if (is_file($file)) {
        return false;
    }
}

use App\Controllers\AuthController;
use App\Controllers\CategoriasController;
use App\Controllers\ClientesController;
use App\Controllers\CotizadorController;
use App\Controllers\DashboardController;
use App\Controllers\FilamentosController;
use App\Controllers\ImpresorasController;
use App\Controllers\PedidosController;
use App\Controllers\ProductosController;
use App\Controllers\ProduccionController;
use App\Controllers\ProveedoresController;
use App\Controllers\ComprasController;
use App\Controllers\TiendaController;
use App\Controllers\AnalyticsController;
use App\Controllers\AiController;
use App\Controllers\MediaController;
use App\Controllers\ThumbnailController;
use App\Controllers\MercadoPagoController;
use App\Controllers\MetaCatalogController;
use App\Controllers\EstructurasPrecioController;
use App\Repositories\EstructurasPrecioRepository;
use App\Services\OpenAiService;
use App\Services\MetaCapiService;
use App\Services\MakerWorldScraper;
use App\Helpers\UploadHelper;
use App\Repositories\TiendaRepository;
use App\Repositories\AnalyticsRepository;
use App\Middleware\AuthMiddleware;
use App\Middleware\CorsMiddleware;
use Slim\Factory\AppFactory;
use Slim\Routing\RouteCollectorProxy;
use DI\ContainerBuilder;

use App\Repositories\ProductoRepository;
use App\Repositories\DashboardRepository;
use App\Repositories\ClienteRepository;

// ── Bootstrap ────────────────────────────────────────────────────────────────
require_once __DIR__ . '/../vendor/autoload.php';

$config = require __DIR__ . '/../config/config.php';

if (!empty($config['app']['debug'])) {
    ini_set('display_errors', '1');
    ini_set('display_startup_errors', '1');
    error_reporting(E_ALL);
} else {
    ini_set('display_errors', '0');
    ini_set('display_startup_errors', '0');
    error_reporting(0);
}

$containerBuilder = new ContainerBuilder();
$containerBuilder->addDefinitions([
    'config' => $config,
    PDO::class => function ($c) {
        return (new \App\Database($c->get('config')))->getConnection();
    },
    OpenAiService::class => function ($c) {
        return new OpenAiService($c->get('config'));
    },
    MakerWorldScraper::class => function () {
        return new MakerWorldScraper();
    },
    AiController::class => function ($c) {
        return new AiController($c->get(OpenAiService::class), $c->get(MakerWorldScraper::class), $c->get(ProductoRepository::class));
    },
    ProductoRepository::class => function ($c) {
        return new ProductoRepository($c->get(PDO::class));
    },
    ProductosController::class => function ($c) {
        return new ProductosController($c->get(ProductoRepository::class));
    },
    DashboardRepository::class => function ($c) {
        return new DashboardRepository($c->get(PDO::class));
    },
    DashboardController::class => function ($c) {
        return new DashboardController($c->get(DashboardRepository::class));
    },
    ClienteRepository::class => function ($c) {
        return new ClienteRepository($c->get(PDO::class));
    },
    ClientesController::class => function ($c) {
        return new ClientesController($c->get(ClienteRepository::class));
    },
    TiendaRepository::class => function ($c) {
        return new TiendaRepository($c->get(PDO::class));
    },
    TiendaController::class => function ($c) {
        return new TiendaController($c->get(TiendaRepository::class));
    },
    AnalyticsRepository::class => function ($c) {
        return new AnalyticsRepository($c->get(PDO::class));
    },
    AnalyticsController::class => function ($c) {
        return new AnalyticsController($c->get(AnalyticsRepository::class));
    },
    MetaCapiService::class => function ($c) {
        return new MetaCapiService($c->get('config'));
    },
    MercadoPagoController::class => function ($c) {
        return new MercadoPagoController($c->get(PDO::class), $c->get(MetaCapiService::class), $c->get('config'));
    },
    AuthController::class => function ($c) {
        return new AuthController($c->get('config'));
    },
    CategoriasController::class => function ($c) {
        return new CategoriasController($c->get('config'));
    },
    ComprasController::class => function ($c) {
        return new ComprasController($c->get('config'));
    },
    CotizadorController::class => function ($c) {
        return new CotizadorController($c->get('config'));
    },
    FilamentosController::class => function ($c) {
        return new FilamentosController($c->get('config'));
    },
    ImpresorasController::class => function ($c) {
        return new ImpresorasController($c->get('config'));
    },
    PedidosController::class => function ($c) {
        return new PedidosController($c->get('config'));
    },
    ProduccionController::class => function ($c) {
        return new ProduccionController($c->get('config'));
    },
    ProveedoresController::class => function ($c) {
        return new ProveedoresController($c->get('config'));
    },
    MediaController::class => function ($c) {
        return new MediaController($c->get(PDO::class));
    },
    ThumbnailController::class => function () {
        return new ThumbnailController();
    },
    MetaCatalogController::class => function ($c) {
        return new MetaCatalogController($c->get(PDO::class));
    },
    EstructurasPrecioRepository::class => function ($c) {
        return new EstructurasPrecioRepository($c->get(PDO::class));
    },
    EstructurasPrecioController::class => function ($c) {
        return new EstructurasPrecioController($c->get(EstructurasPrecioRepository::class));
    },
]);
$container = $containerBuilder->build();
AppFactory::setContainer($container);

// ── App setup ────────────────────────────────────────────────────────────────
$app = AppFactory::create();
$app->setBasePath('');

// Strip trailing slashes for cleaner URLs
$app->addRoutingMiddleware();

// Parse incoming request bodies (JSON, form, etc.)
$app->addBodyParsingMiddleware();

// CORS – must be added before routing so OPTIONS is handled first
$app->add(new CorsMiddleware());

// Error middleware – last registered, first executed
$errorMiddleware = $app->addErrorMiddleware(
    (bool) ($config['app']['debug'] ?? false),
    true,
    true
);

// Custom error handler to always return JSON
$errorMiddleware->setDefaultErrorHandler(
    function (
        \Psr\Http\Message\ServerRequestInterface $request,
        \Throwable $exception,
        bool $displayErrorDetails
    ) use ($app): \Psr\Http\Message\ResponseInterface {
        $response = $app->getResponseFactory()->createResponse();
        $code = ($exception instanceof \Slim\Exception\HttpException) ? $exception->getCode() : 500;
        $payload  = [
            'success' => false,
            'message' => $exception->getMessage() ?: 'Error interno del servidor',
        ];
        if ($displayErrorDetails) {
            $payload['trace'] = $exception->getTraceAsString();
        }
        $response->getBody()->write(
            json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)
        );
        return $response
            ->withStatus($code)
            ->withHeader('Content-Type', 'application/json');
    }
);

// ── Auth middleware instance (shared) ────────────────────────────────────────
$auth = new AuthMiddleware($config);

$streamImage = function (string $path, \Psr\Http\Message\ResponseInterface $res) {
    $pubHtml = dirname(__DIR__, 2);
    $domainsDir = dirname($pubHtml);
    $candidates = [
        __DIR__ . '/uploads/' . $path,
        $pubHtml . '/backend/uploads/' . $path,
        $pubHtml . '/sistema/backend/public/uploads/' . $path,
        $pubHtml . '/sistema/uploads/' . $path,
        $pubHtml . '/uploads/' . $path,
        $domainsDir . '/sistema.3ld.com.ar/public_html/backend/public/uploads/' . $path,
        $domainsDir . '/sistema.3ld.com.ar/public_html/uploads/' . $path,
    ];
    foreach ($candidates as $cand) {
        if (is_file($cand)) {
            $ext = strtolower(pathinfo($cand, PATHINFO_EXTENSION));
            $mimes = [
                'jpg' => 'image/jpeg',
                'jpeg' => 'image/jpeg',
                'png' => 'image/png',
                'webp' => 'image/webp',
                'gif' => 'image/gif',
                'svg' => 'image/svg+xml'
            ];
            $mime = $mimes[$ext] ?? 'image/jpeg';
            $res->getBody()->write(file_get_contents($cand));
            return $res->withHeader('Content-Type', $mime)
                       ->withHeader('Cache-Control', 'public, max-age=604800');
        }
    }
    $res->getBody()->write(json_encode(['success' => false, 'message' => 'Image not found']));
    return $res->withStatus(404)->withHeader('Content-Type', 'application/json');
};

$app->get('/backend/public/uploads/{path:.+}', function ($req, $res, $args) use ($streamImage) {
    return $streamImage($args['path'], $res);
});
$app->get('/backend/uploads/{path:.+}', function ($req, $res, $args) use ($streamImage) {
    return $streamImage($args['path'], $res);
});
$app->get('/uploads/{path:.+}', function ($req, $res, $args) use ($streamImage) {
    return $streamImage($args['path'], $res);
});

// ── Routes ───────────────────────────────────────────────────────────────────
$app->group('/api/v1', function (RouteCollectorProxy $api) use ($config, $auth, $container) {

    $api->get('/sync-uploads', function ($req, $res) {
        $pubHtml = dirname(__DIR__, 2);
        $domainsDir = dirname($pubHtml);
        
        $destDirs = [
            __DIR__ . '/uploads/productos/',
            $pubHtml . '/backend/uploads/productos/',
            $pubHtml . '/sistema/backend/public/uploads/productos/',
            $pubHtml . '/sistema/uploads/productos/',
            $domainsDir . '/sistema.3ld.com.ar/public_html/backend/public/uploads/productos/',
            $domainsDir . '/sistema.3ld.com.ar/public_html/uploads/productos/',
        ];
        
        foreach ($destDirs as $d) {
            if (!is_dir($d)) {
                @mkdir($d, 0777, true);
            }
        }
        
        $primaryDest = __DIR__ . '/uploads/productos/';
        $sources = [
            $pubHtml . '/backend/uploads/productos/',
            $pubHtml . '/sistema/backend/public/uploads/productos/',
            $pubHtml . '/sistema/uploads/productos/',
            $pubHtml . '/uploads/productos/',
            $primaryDest,
        ];
        
        $copied = 0;
        foreach ($sources as $srcDir) {
            if (is_dir($srcDir)) {
                $files = scandir($srcDir);
                foreach ($files as $f) {
                    if ($f === '.' || $f === '..') continue;
                    $srcFile = $srcDir . $f;
                    if (!is_file($srcFile)) continue;
                    
                    foreach ($destDirs as $targetDir) {
                        if (is_dir($targetDir)) {
                            $targetFile = $targetDir . $f;
                            if (!file_exists($targetFile) || filesize($targetFile) !== filesize($srcFile)) {
                                if (@copy($srcFile, $targetFile)) {
                                    $copied++;
                                }
                            }
                        }
                    }
                }
            }
        }
        
        $res->getBody()->write(json_encode([
            'success' => true,
            'dest' => $primaryDest,
            'copied' => $copied,
            'totalInDest' => is_dir($primaryDest) ? count(scandir($primaryDest)) - 2 : 0,
        ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));
        return $res->withHeader('Content-Type', 'application/json');
    })->add($auth);

    // ── Auth ─────────────────────────────────────────────────────────────────
    $api->group('/auth', function (RouteCollectorProxy $g) use ($config, $container, $auth) {
        $g->post('/login[/]', function ($req, $res) use ($container) {
            return $container->get(AuthController::class)->login($req, $res);
        });

        // Protected auth routes
        $g->get('/me[/]', function ($req, $res) use ($container) {
            return $container->get(AuthController::class)->me($req, $res);
        })->add($auth);

        $g->post('/refresh[/]', function ($req, $res) use ($container) {
            return $container->get(AuthController::class)->refresh($req, $res);
        })->add($auth);
    });

    // ── Dashboard ─────────────────────────────────────────────────────────────
    $api->group('/dashboard', function (RouteCollectorProxy $g) use ($container) {
        $g->get('/ventas-variantes[/]', function ($req, $res) use ($container) {
            try {
                $report = new \App\Services\SalesReport($container->get(PDO::class));
                return \App\Helpers\Response::success($report->read($req->getQueryParams()))
                    ->withHeader('Cache-Control', 'private, no-store');
            } catch (\InvalidArgumentException $e) {
                return \App\Helpers\Response::error($e->getMessage(), 422);
            }
        });
        $g->get('/kpis[/]',    function ($req, $res) use ($container) {
            return $container->get(DashboardController::class)->kpis($req, $res);
        });
        $g->get('/alertas[/]', function ($req, $res) use ($container) {
            return $container->get(DashboardController::class)->alertas($req, $res);
        });
    })->add($auth);

    // ── Clientes ──────────────────────────────────────────────────────────────
    $api->group('/clientes', function (RouteCollectorProxy $g) use ($container) {

        $g->group('/{id}/cuenta-corriente', function (RouteCollectorProxy $cc) use ($container) {
            $atender = static fn($req, $args, $accion) =>
                (new \App\Controllers\CuentaCorrienteController($container->get(PDO::class)))
                    ->atender($req, (int) $args['id'], $accion, (int) ($args['cobro'] ?? 0));
            $cc->get('', fn($req, $res, $args) => $atender($req, $args, 'listar'));
            $cc->post('/apertura', fn($req, $res, $args) => $atender($req, $args, 'abrir'));
            $cc->post('/cobros', fn($req, $res, $args) => $atender($req, $args, 'cobrar'));
            $cc->post('/anticipos', fn($req, $res, $args) => $atender($req, $args, 'anticipar'));
            $cc->post('/aplicar-credito', fn($req, $res, $args) => $atender($req, $args, 'credito'));
            $cc->post('/cobros/{cobro}/reversion', fn($req, $res, $args) => $atender($req, $args, 'revertir'));
        });
        $g->get('[/]',        function ($req, $res) use ($container) {
            return $container->get(ClientesController::class)->index($req, $res);
        });
        $g->get('/{id}',   function ($req, $res, $args) use ($container) {
            return $container->get(ClientesController::class)->show($req, $res, $args);
        });
        $g->post('[/]',       function ($req, $res) use ($container) {
            return $container->get(ClientesController::class)->create($req, $res);
        });
        $g->get('/{id}/precios-especiales[/]', function ($req, $res, $args) use ($container) {
            return $container->get(ClientesController::class)->getPreciosEspeciales($req, $res, $args);
        });
        $g->post('/{id}/precios-especiales[/]', function ($req, $res, $args) use ($container) {
            return $container->get(ClientesController::class)->setPrecioEspecial($req, $res, $args);
        });
        $g->delete('/{id}/precios-especiales/{productoId}', function ($req, $res, $args) use ($container) {
            return $container->get(ClientesController::class)->deletePrecioEspecial($req, $res, $args);
        });
        $g->put('/{id}',   function ($req, $res, $args) use ($container) {
            return $container->get(ClientesController::class)->update($req, $res, $args);
        });
        $g->delete('/{id}',function ($req, $res, $args) use ($container) {
            return $container->get(ClientesController::class)->destroy($req, $res, $args);
        });
    })->add($auth);

    // ── Categorías ────────────────────────────────────────────────────────────
    $api->group('/categorias', function (RouteCollectorProxy $g) use ($container) {
        $g->get('[/]', function ($req, $res) use ($container) {
            return $container->get(CategoriasController::class)->index($req, $res);
        });
        $g->post('[/]', function ($req, $res) use ($container) {
            return $container->get(CategoriasController::class)->create($req, $res);
        });
        $g->put('/{id}', function ($req, $res, $args) use ($container) {
            return $container->get(CategoriasController::class)->update($req, $res, $args);
        });
        $g->delete('/{id}', function ($req, $res, $args) use ($container) {
            return $container->get(CategoriasController::class)->destroy($req, $res, $args);
        });
    })->add($auth);

    // ── Proveedores ───────────────────────────────────────────────────────────
    $api->group('/proveedores', function (RouteCollectorProxy $g) use ($container) {
        $g->get('[/]',        function ($req, $res) use ($container) {
            return $container->get(ProveedoresController::class)->index($req, $res);
        });
        $g->get('/{id}',   function ($req, $res, $args) use ($container) {
            return $container->get(ProveedoresController::class)->show($req, $res, $args);
        });
        $g->get('/{id}/articulos[/]', function ($req, $res, $args) use ($container) {
            return $container->get(ProveedoresController::class)->articulos($req, $res, $args);
        });
        $g->post('[/]',       function ($req, $res) use ($container) {
            return $container->get(ProveedoresController::class)->create($req, $res);
        });
        $g->put('/{id}',   function ($req, $res, $args) use ($container) {
            return $container->get(ProveedoresController::class)->update($req, $res, $args);
        });
        $g->delete('/{id}',function ($req, $res, $args) use ($container) {
            return $container->get(ProveedoresController::class)->destroy($req, $res, $args);
        });
    })->add($auth);

    // ── Compras ───────────────────────────────────────────────────────────────
    $api->group('/compras', function (RouteCollectorProxy $g) use ($container) {
        $g->get('[/]',      function ($req, $res) use ($container) {
            return $container->get(ComprasController::class)->index($req, $res);
        });
        $g->get('/{id}', function ($req, $res, $args) use ($container) {
            return $container->get(ComprasController::class)->show($req, $res, $args);
        });
        $g->post('[/]',     function ($req, $res) use ($container) {
            return $container->get(ComprasController::class)->create($req, $res);
        });
    })->add($auth);

    // ── Productos ─────────────────────────────────────────────────────────────
    $api->group('/productos', function (RouteCollectorProxy $g) use ($container) {
        $g->get('[/]',        function ($req, $res) use ($container) {
            return $container->get(ProductosController::class)->index($req, $res);
        });
        $g->get('/{id}',   function ($req, $res, $args) use ($container) {
            return $container->get(ProductosController::class)->show($req, $res, $args);
        });
        $g->get('/{id}/movimientos[/]', function ($req, $res, $args) use ($container) {
            return $container->get(ProductosController::class)->movimientos($req, $res, $args);
        });
        $g->post('[/]',       function ($req, $res) use ($container) {
            return $container->get(ProductosController::class)->create($req, $res);
        });
        $g->put('/{id}',   function ($req, $res, $args) use ($container) {
            return $container->get(ProductosController::class)->update($req, $res, $args);
        });
        $g->delete('/{id}',function ($req, $res, $args) use ($container) {
            return $container->get(ProductosController::class)->destroy($req, $res, $args);
        });
    })->add($auth);

    // ── Pedidos ───────────────────────────────────────────────────────────────
    $api->group('/pedidos', function (RouteCollectorProxy $g) use ($container) {
        $g->get('[/]',                  function ($req, $res) use ($container) {
            return $container->get(PedidosController::class)->index($req, $res);
        });
        $g->get('/tienda/avisos', function ($req, $res) use ($container) {
            return $container->get(PedidosController::class)->avisosTienda($req, $res);
        });
        $g->put('/{id:[0-9]+}/atendido', function ($req, $res, $args) use ($container) {
            return $container->get(PedidosController::class)->marcarAtendido($req, $res, $args);
        });
        $g->get('/items[/]',            function ($req, $res) use ($container) {
            return $container->get(PedidosController::class)->itemsIndex($req, $res);
        });
        $g->put('/items/bulk-estado',   function ($req, $res) use ($container) {
            return $container->get(PedidosController::class)->cambiarEstadoItemsBulk($req, $res);
        });
        $g->put('/items/{id}/estado',function ($req, $res, $args) use ($container) {
            return $container->get(PedidosController::class)->cambiarEstadoItem($req, $res, $args);
        });
        $g->put('/items/{id}',       function ($req, $res, $args) use ($container) {
            return $container->get(PedidosController::class)->updateItem($req, $res, $args);
        });
        $g->delete('/items/{id}',    function ($req, $res, $args) use ($container) {
            return $container->get(PedidosController::class)->deleteItem($req, $res, $args);
        });
        $g->get('/{id}',             function ($req, $res, $args) use ($container) {
            return $container->get(PedidosController::class)->show($req, $res, $args);
        });
        $g->post('[/]',                 function ($req, $res) use ($container) {
            return $container->get(PedidosController::class)->create($req, $res);
        });
        $g->put('/{id}',             function ($req, $res, $args) use ($container) {
            return $container->get(PedidosController::class)->update($req, $res, $args);
        });
        $g->delete('/{id}',          function ($req, $res, $args) use ($container) {
            return $container->get(PedidosController::class)->destroy($req, $res, $args);
        });
        $g->post('/{id}/items',      function ($req, $res, $args) use ($container) {
            return $container->get(PedidosController::class)->addItem($req, $res, $args);
        });
        $g->get('/{id}/simular-entrega', function ($req, $res, $args) use ($container) {
            return $container->get(PedidosController::class)->simularEntrega($req, $res, $args);
        });
        $g->put('/{id}/estado',      function ($req, $res, $args) use ($container) {
            return $container->get(PedidosController::class)->cambiarEstado($req, $res, $args);
        });
    })->add($auth);

    // ── Filamentos ────────────────────────────────────────────────────────────
    $api->group('/filamentos', function (RouteCollectorProxy $g) use ($container) {
        $g->get('[/]',              function ($req, $res) use ($container) {
            return $container->get(FilamentosController::class)->index($req, $res);
        });
        $g->get('/{id}',         function ($req, $res, $args) use ($container) {
            return $container->get(FilamentosController::class)->show($req, $res, $args);
        });
        $g->post('[/]',             function ($req, $res) use ($container) {
            return $container->get(FilamentosController::class)->create($req, $res);
        });
        $g->put('/{id}',         function ($req, $res, $args) use ($container) {
            return $container->get(FilamentosController::class)->update($req, $res, $args);
        });
        $g->delete('/{id}',      function ($req, $res, $args) use ($container) {
            return $container->get(FilamentosController::class)->destroy($req, $res, $args);
        });
        $g->put('/{id}/stock', function ($req, $res, $args) use ($container) {
            return $container->get(FilamentosController::class)->updateStock($req, $res, $args);
        });
    })->add($auth);

    // ── Impresoras ────────────────────────────────────────────────────────────
    $api->group('/impresoras', function (RouteCollectorProxy $g) use ($container) {
        $g->get('[/]',             function ($req, $res) use ($container) {
            return $container->get(ImpresorasController::class)->index($req, $res);
        });
        $g->get('/{id}',        function ($req, $res, $args) use ($container) {
            return $container->get(ImpresorasController::class)->show($req, $res, $args);
        });
        $g->post('[/]',            function ($req, $res) use ($container) {
            return $container->get(ImpresorasController::class)->create($req, $res);
        });
        $g->put('/{id}',        function ($req, $res, $args) use ($container) {
            return $container->get(ImpresorasController::class)->update($req, $res, $args);
        });
        $g->delete('/{id}',     function ($req, $res, $args) use ($container) {
            return $container->get(ImpresorasController::class)->destroy($req, $res, $args);
        });
        $g->put('/{id}/estado', function ($req, $res, $args) use ($container) {
            return $container->get(ImpresorasController::class)->cambiarEstado($req, $res, $args);
        });
    })->add($auth);

    // ── Órdenes de Producción ─────────────────────────────────────────────────
    $api->group('/ordenes', function (RouteCollectorProxy $g) use ($container) {
        $g->get('[/]',              function ($req, $res) use ($container) {
            return $container->get(ProduccionController::class)->index($req, $res);
        });
        $g->get('/{id}',         function ($req, $res, $args) use ($container) {
            return $container->get(ProduccionController::class)->show($req, $res, $args);
        });
        $g->post('[/]',             function ($req, $res) use ($container) {
            return $container->get(ProduccionController::class)->create($req, $res);
        });
        $g->put('/{id}',         function ($req, $res, $args) use ($container) {
            return $container->get(ProduccionController::class)->update($req, $res, $args);
        });
        $g->delete('/{id}',      function ($req, $res, $args) use ($container) {
            return $container->get(ProduccionController::class)->destroy($req, $res, $args);
        });
        $g->put('/{id}/estado',  function ($req, $res, $args) use ($container) {
            return $container->get(ProduccionController::class)->cambiarEstado($req, $res, $args);
        });
        $g->post('/{id}/falla',  function ($req, $res, $args) use ($container) {
            return $container->get(ProduccionController::class)->registrarFalla($req, $res, $args);
        });
    })->add($auth);

    // ── Cotizador ─────────────────────────────────────────────────────────────
    $api->group('/cotizador', function (RouteCollectorProxy $g) use ($container) {
        $g->post('/calcular', function ($req, $res) use ($container) {
            return $container->get(CotizadorController::class)->calcular($req, $res);
        });
        $g->post('/guardar',  function ($req, $res) use ($container) {
            return $container->get(CotizadorController::class)->guardar($req, $res);
        });
        $g->get('/config',    function ($req, $res) use ($container) {
            return $container->get(CotizadorController::class)->config($req, $res);
        });
    })->add($auth);

    // Envíos y rótulos de pedidos
    $api->map(['GET', 'POST'], '/pedidos/{id:[0-9]+}/envio', function ($req, $res, $args) use ($container) {
        return (new \App\Controllers\ShippingController($container->get(PDO::class)))->order($req, (int) $args['id']);
    })->add($auth);
    $api->group('/envios', function (RouteCollectorProxy $g) use ($container) {
        $g->post('', function ($req, $res) use ($container) {
            return (new \App\Controllers\ShippingController($container->get(PDO::class)))->manual($req);
        });
        $g->map(['GET', 'PUT'], '/{ref}', function ($req, $res, $args) use ($container) {
            return (new \App\Controllers\ShippingController($container->get(PDO::class)))->shipment($req, $args['ref']);
        });
        $g->post('/{ref}/importar', function ($req, $res, $args) use ($container) {
            return (new \App\Controllers\ShippingController($container->get(PDO::class)))->import($args['ref']);
        });
        $g->map(['GET', 'POST'], '/{ref}/rotulo', function ($req, $res, $args) use ($container) {
            return (new \App\Controllers\ShippingController($container->get(PDO::class)))->label($req, $res, $args['ref']);
        });
    })->add($auth);

    // Cotizaciones de MiCorreo para el punto de venta
    $api->get('/envios/mi-correo/estado', function ($req, $res) {
        return (new \App\Controllers\MiCorreoController())->availability();
    })->add($auth);
    $api->post('/envios/mi-correo/cotizar', function ($req, $res) {
        return (new \App\Controllers\MiCorreoController())->quote($req);
    })->add($auth);

    // ── Config / Costos (admin only) ──────────────────────────────────────────
    $api->group('/config', function (RouteCollectorProxy $g) use ($container) {
        $g->get('/mi-correo', function ($req, $res) {
            return (new \App\Controllers\MiCorreoController())->status($req);
        });
        $g->post('/mi-correo', function ($req, $res) {
            return (new \App\Controllers\MiCorreoController())->save($req);
        });
        $g->get('/meta-capi', function ($req,$res) { return (new \App\Controllers\MetaTrackingController())->status($req,$res); });
        $g->post('/meta-capi', function ($req,$res) { return (new \App\Controllers\MetaTrackingController())->save($req,$res); });
        $g->get('/costos',  function ($req, $res) use ($container) {
            return $container->get(CotizadorController::class)->config($req, $res);
        });
        $g->put('/costos',  function ($req, $res) use ($container) {
            return $container->get(CotizadorController::class)->updateConfig($req, $res);
        });
        $g->get('/mercadopago', function ($req, $res) use ($container) {
            return $container->get(MercadoPagoController::class)->getConfig($req, $res);
        });
        $g->post('/mercadopago', function ($req, $res) use ($container) {
            return $container->get(MercadoPagoController::class)->saveConfig($req, $res);
        });
        $g->post('/mercadopago/test', function ($req, $res) use ($container) {
            return $container->get(MercadoPagoController::class)->testConnection($req, $res);
        });
    })->add($auth);

    // Tienda Admin
    $api->group('/tienda', function (RouteCollectorProxy $g) use ($container) {
        $g->get('/arrepentimientos', function ($req, $res) use ($container) { return (new \App\Controllers\ReturnController($container->get(PDO::class)))->index($req, $res); });
        $g->post('/arrepentimientos', function ($req, $res) use ($container) { return (new \App\Controllers\ReturnController($container->get(PDO::class)))->register($req, $res); });
        $g->post('/arrepentimientos/{id}/movimientos', function ($req, $res, $args) use ($container) { return (new \App\Controllers\ReturnController($container->get(PDO::class)))->movement($req, $res, $args); });
        $g->post('/productos/bulk-update', function ($req, $res) use ($container) {
            return $container->get(TiendaController::class)->bulkUpdate($req, $res);
        });
        $g->put('/productos/{id}', function ($req, $res, $args) use ($container) {
            return $container->get(TiendaController::class)->updateProducto($req, $res, $args);
        });
        $g->post('/productos/{id}/toggle', function ($req, $res, $args) use ($container) {
            return $container->get(TiendaController::class)->toggle($req, $res, $args);
        });
        $g->post('/config', function ($req, $res) use ($container) {
            return $container->get(TiendaController::class)->saveConfig($req, $res);
        });
    })->add($auth);


    // AI & MakerWorld Integration
    $api->group('/ai', function (RouteCollectorProxy $g) use ($container) {
        $g->post('/import-makerworld', function ($req, $res) use ($container) {
            return $container->get(AiController::class)->importMakerWorld($req, $res);
        });
        $g->post('/generate-text', function ($req, $res) use ($container) {
            return $container->get(AiController::class)->generateText($req, $res);
        });
        $g->post('/generate-seo', function ($req, $res) use ($container) {
            return $container->get(AiController::class)->generateSeo($req, $res);
        });
        $g->post('/generate-social-calendar', function ($req, $res) use ($container) {
            return $container->get(AiController::class)->generateSocialCalendar($req, $res);
        });
    })->add($auth);

    // Media / Biblioteca Multimedia
    $api->group('/media', function (RouteCollectorProxy $g) use ($container) {
        $g->get('[/]', function ($req, $res) use ($container) {
            return $container->get(MediaController::class)->index($req, $res);
        });
        $g->post('/upload[/]', function ($req, $res) use ($container) {
            return $container->get(MediaController::class)->upload($req, $res);
        });
        $g->post('/batch-optimize[/]', function ($req, $res) use ($container) {
            return $container->get(MediaController::class)->batchOptimize($req, $res);
        });
        $g->delete('/delete[/]', function ($req, $res) use ($container) {
            return $container->get(MediaController::class)->delete($req, $res);
        });
    })->add($auth);

    // Estructuras de Precio por Cantidad (Escalas por Volumen)
    $api->group('/estructuras-precio', function (RouteCollectorProxy $g) use ($container) {
        $g->get('[/]', function ($req, $res) use ($container) {
            return $container->get(EstructurasPrecioController::class)->index($req, $res);
        });
        $g->post('[/]', function ($req, $res) use ($container) {
            return $container->get(EstructurasPrecioController::class)->store($req, $res);
        });
        $g->delete('/{id}[/]', function ($req, $res, $args) use ($container) {
            return $container->get(EstructurasPrecioController::class)->destroy($req, $res, $args);
        });
        $g->get('/{id}/productos[/]', function ($req, $res, $args) use ($container) {
            return $container->get(EstructurasPrecioController::class)->getProductos($req, $res, $args);
        });
        $g->post('/{id}/aplicar[/]', function ($req, $res, $args) use ($container) {
            return $container->get(EstructurasPrecioController::class)->apply($req, $res, $args);
        });
    })->add($auth);

    // Analytics Admin
    $api->group('/analytics', function (RouteCollectorProxy $g) use ($container) {
        $g->get('/stats', function ($req, $res) use ($container) {
            return $container->get(AnalyticsController::class)->getStats($req, $res);
        });
    })->add($auth);
});

// Tienda Pública (sin autenticación requerida)
$app->post('/api/v1/analytics/track', function ($req, $res) use ($container) {
    return $container->get(AnalyticsController::class)->track($req, $res);
});
$app->post('/api/analytics/track', function ($req, $res) use ($container) {
    return $container->get(AnalyticsController::class)->track($req, $res);
});
$app->get('/api/v1/tienda/productos', function ($req, $res) use ($container) {
    return $container->get(TiendaController::class)->getProductos($req, $res);
});
$app->get('/api/v1/tienda/compartir/{id:[0-9]+}', function ($req, $res, $args) use ($container) {
    return $container->get(TiendaController::class)->compartirProducto($res, (int)$args['id']);
});
$app->get('/api/v1/tienda/categorias', function ($req, $res) use ($container) {
    return $container->get(TiendaController::class)->getCategorias($req, $res);
});
$app->get('/api/v1/tienda/config', function ($req, $res) use ($container) {
    return $container->get(TiendaController::class)->getConfig($req, $res);
});
$app->get('/api/v1/tienda/mercadopago/status', function ($req, $res) use ($container) {
    return $container->get(MercadoPagoController::class)->getPublicStatus($req, $res);
});
$app->post('/api/v1/tienda/arrepentimiento', function ($req, $res) { return (new \App\Controllers\ReturnController())->create($req, $res); });
$app->post('/api/v1/tienda/envios/borrador-whatsapp', function ($req, $res) use ($container) {
    return (new \App\Controllers\ShippingController($container->get(PDO::class)))->whatsapp($req);
});
$app->get('/api/v1/tienda/envios/mi-correo', function ($req, $res) {
    return (new \App\Controllers\MiCorreoController())->availability();
});
$app->post('/api/v1/tienda/checkout/cotizar', function ($req, $res) use ($container) {
    return $container->get(MercadoPagoController::class)->quoteCheckout($req, $res);
});
$app->post('/api/v1/tienda/mercadopago/crear-preferencia', function ($req, $res) use ($container) {
    return $container->get(MercadoPagoController::class)->createPreference($req, $res);
});
$app->get('/api/v1/tienda/pedido/{numero}', function ($req, $res, $args) use ($container) {
    return $container->get(MercadoPagoController::class)->getPedidoPublico($req, $res, $args);
});

// Webhook Mercado Pago (público)
$app->post('/api/v1/mercadopago/webhook', function ($req, $res) use ($container) {
    return $container->get(MercadoPagoController::class)->webhook($req, $res);
});
$app->get('/api/v1/mercadopago/webhook', function ($req, $res) use ($container) {
    return $container->get(MercadoPagoController::class)->webhook($req, $res);
});

// Proxy público de imágenes de MakerWorld
$app->get('/api/v1/ai/proxy-image', function ($req, $res) use ($container) {
    return $container->get(AiController::class)->proxyImage($req, $res);
});

// Thumbnails optimizados dinámicos
$app->get('/api/v1/thumbnail', function ($req, $res) use ($container) {
    return $container->get(ThumbnailController::class)->getThumbnail($req, $res);
});

// Dynamic Sitemap XML
$app->get('/sitemap.xml', function ($req, $res) use ($container) {
    $db = $container->get(\PDO::class);
    $xml = '<?xml version="1.0" encoding="UTF-8"?>' . "\n";
    $xml .= '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">' . "\n";
    
    // Home Tienda
    $xml .= "  <url>\n";
    $xml .= "    <loc>https://3ld.com.ar/</loc>\n";
    $xml .= "    <changefreq>daily</changefreq>\n";
    $xml .= "    <priority>1.0</priority>\n";
    $xml .= "  </url>\n";
    $xml .= "  <url>\n";
    $xml .= "    <loc>https://3ld.com.ar/tienda</loc>\n";
    $xml .= "    <changefreq>daily</changefreq>\n";
    $xml .= "    <priority>0.9</priority>\n";
    $xml .= "  </url>\n";

    try {
        // Categorías
        $stmtCats = $db->query("SELECT nombre FROM categorias_producto WHERE activo = 1");
        while ($cat = $stmtCats->fetch(\PDO::FETCH_ASSOC)) {
            $catUrl = 'https://3ld.com.ar/tienda?categoria=' . urlencode($cat['nombre']);
            $xml .= "  <url>\n";
            $xml .= "    <loc>" . htmlspecialchars($catUrl) . "</loc>\n";
            $xml .= "    <changefreq>weekly</changefreq>\n";
            $xml .= "    <priority>0.8</priority>\n";
            $xml .= "  </url>\n";
        }

        // Artículos y Productos
        $stmtProds = $db->query("SELECT id, nombre, descripcion, imagen_url, updated_at FROM productos WHERE activo = 1 AND es_tienda = 1 AND es_vendible = 1 ORDER BY id DESC");
        while ($prod = $stmtProds->fetch(\PDO::FETCH_ASSOC)) {
            $prodUrl = 'https://3ld.com.ar/tienda?producto=' . $prod['id'];
            $lastMod = !empty($prod['updated_at']) ? date('Y-m-d', strtotime($prod['updated_at'])) : date('Y-m-d');
            $xml .= "  <url>\n";
            $xml .= "    <loc>" . htmlspecialchars($prodUrl) . "</loc>\n";
            $xml .= "    <lastmod>{$lastMod}</lastmod>\n";
            $xml .= "    <changefreq>weekly</changefreq>\n";
            $xml .= "    <priority>0.85</priority>\n";
            if (!empty($prod['imagen_url'])) {
                $imgUrl = str_starts_with($prod['imagen_url'], 'http') ? $prod['imagen_url'] : 'https://3ld.com.ar' . (str_starts_with($prod['imagen_url'], '/') ? '' : '/') . $prod['imagen_url'];
                $xml .= "    <image:image>\n";
                $xml .= "      <image:loc>" . htmlspecialchars($imgUrl) . "</image:loc>\n";
                $xml .= "      <image:title>" . htmlspecialchars($prod['nombre']) . "</image:title>\n";
                $xml .= "    </image:image>\n";
            }
            $xml .= "  </url>\n";
        }
    } catch (\Throwable $e) {
        // Fallback básico
    }

    $xml .= '</urlset>';

    $res->getBody()->write($xml);
    return $res->withHeader('Content-Type', 'application/xml; charset=utf-8')
               ->withHeader('Cache-Control', 'public, max-age=3600');
});
$app->get('/api/v1/sitemap.xml', function ($req, $res) use ($container) {
    // Redirigir o llamar la misma función
    return $res->withHeader('Location', '/sitemap.xml')->withStatus(301);
});

// ── Meta Catalog Feeds (Facebook, Instagram & WhatsApp) ──────────────────────
$app->get('/api/v1/meta/catalog.xml', function ($req, $res) use ($container) {
    return $container->get(MetaCatalogController::class)->getXml($req, $res);
});
$app->get('/meta-catalog.xml', function ($req, $res) use ($container) {
    return $container->get(MetaCatalogController::class)->getXml($req, $res);
});
$app->get('/api/v1/meta/catalog.csv', function ($req, $res) use ($container) {
    return $container->get(MetaCatalogController::class)->getCsv($req, $res);
});
$app->get('/meta-catalog.csv', function ($req, $res) use ($container) {
    return $container->get(MetaCatalogController::class)->getCsv($req, $res);
});
$app->get('/api/v1/meta/status', function ($req, $res) use ($container) {
    return $container->get(MetaCatalogController::class)->getStatus($req, $res);
});

// Feed Google independiente, compatible con Merchant Center.
$app->get('/api/v1/google/catalog.xml', function ($req, $res) use ($container) {
    return $container->get(MetaCatalogController::class)->getGoogleXml($req, $res);
});

// ── Health check (no auth) ───────────────────────────────────────────────────
$app->get('/api/v1/health', function ($req, $res) {
    $releaseFile = dirname(__DIR__) . '/release.txt';
    $release = is_readable($releaseFile) ? trim((string) file_get_contents($releaseFile)) : '';
    $res->getBody()->write(json_encode([
        'success' => true,
        'message' => 'Sistema 3LD API funcionando',
        'version' => '1.0.0',
        'release' => preg_match('/^[a-f0-9]{40}$/D', $release) ? $release : null,
        'time'    => date('c'),
    ]));
    return $res->withHeader('Content-Type', 'application/json');
});

try {
    $app->run();
} catch (\Throwable $e) {
    http_response_code(500);
    header('Content-Type: application/json; charset=UTF-8');
    error_log('[API Error] ' . $e->getMessage() . ' in ' . $e->getFile() . ':' . $e->getLine());
    $isDebug = !empty($config['app']['debug']);
    $payload = [
        'success' => false,
        'error'   => $isDebug ? $e->getMessage() : 'Error interno del servidor',
    ];
    if ($isDebug) {
        $payload['file'] = $e->getFile();
        $payload['line'] = $e->getLine();
    }
    echo json_encode($payload);
    exit;
}
