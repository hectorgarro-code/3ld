<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Database;
use App\Helpers\Response;
use App\Repositories\PedidoRepository;
use App\Services\PedidosTienda;
use App\Services\AvisosPedidosTienda;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Throwable;

class PedidosController
{
    private PedidoRepository $repository;
    private \PDO $db;
    private array $config;

    public function __construct(array $config)
    {
        $this->config = $config;
        $this->db = (new Database($config))->getConnection();
        $this->repository = new PedidoRepository($this->db);
    }

    public function index(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        try {
            $params = $request->getQueryParams();
            $page      = max(1, (int) ($params['page']     ?? 1));
            $perPage   = min(1000, max(1, (int) ($params['per_page'] ?? 500)));
            $offset    = ($page - 1) * $perPage;

            $result = $this->repository->findAll($params, $perPage, $offset);

            $meta = array_intersect_key($result, ['saldo_entregado' => true]);
            return Response::paginated($result['data'], $result['total'], $page, $perPage, $meta);
        } catch (Throwable $e) {
            return Response::error('Error al obtener pedidos: ' . $e->getMessage(), 500);
        }
    }

    public function avisosTienda(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        try {
            PedidosTienda::ensureSchema($this->db);
            (new AvisosPedidosTienda($this->db, $this->config))->reintentarAlTerminarSolicitud();
            return Response::success((new PedidosTienda($this->db))->pendientes())->withHeader('Cache-Control', 'private, no-store');
        } catch (Throwable $e) {
            return Response::error('No pudimos cargar los avisos de la tienda.', 500);
        }
    }

    public function marcarAtendido(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        try {
            PedidosTienda::ensureSchema($this->db);
            $user = $request->getAttribute('user');
            $usuario = isset($user['id']) ? (int) $user['id'] : null;
            $atendido = (new PedidosTienda($this->db))->marcarAtendido((int) $args['id'], $usuario);
            return $atendido ? Response::success(['atendido' => true]) : Response::error('El pedido no está pendiente de atención.', 409);
        } catch (Throwable $e) {
            return Response::error('No pudimos marcar el pedido como atendido.', 500);
        }
    }

    public function show(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        try {
            $id = (int) $args['id'];
            $pedido = $this->repository->findById($id);

            if (!$pedido) {
                return Response::error('Pedido no encontrado', 404);
            }

            return Response::success($pedido);
        } catch (Throwable $e) {
            return Response::error('Error al obtener pedido: ' . $e->getMessage(), 500);
        }
    }

    public function create(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        try {
            $body = $request->getParsedBody() ?? [];
            $user = $request->getAttribute('user');

            if (empty($body['cliente_id'])) {
                return Response::error('El cliente es requerido', 422);
            }

            $pedido = $this->repository->create($body, $user['id'] ?? null);

            return Response::success($pedido, 201);
        } catch (\DomainException $e) {
            return Response::error($e->getMessage(), 422);
        } catch (Throwable $e) {
            return Response::error('Error al crear pedido: ' . $e->getMessage(), 500);
        }
    }

    public function update(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        try {
            $id   = (int) $args['id'];
            $body = $request->getParsedBody() ?? [];

            if (!$this->repository->exists($id)) {
                return Response::error('Pedido no encontrado', 404);
            }

            $pedido = $this->repository->update($id, $body);

            return Response::success($pedido);
        } catch (\DomainException $e) {
            return Response::error($e->getMessage(), 422);
        } catch (Throwable $e) {
            return Response::error('Error al actualizar pedido: ' . $e->getMessage(), 500);
        }
    }

    public function destroy(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        try {
            $id = (int) $args['id'];
            $user = $request->getAttribute('user');

            if (!$this->repository->exists($id)) {
                return Response::error('Pedido no encontrado', 404);
            }

            $this->repository->delete($id, $user['id'] ?? null);

            return Response::success(['message' => 'Pedido anulado correctamente']);
        } catch (\DomainException $e) {
            return Response::error($e->getMessage(), 422);
        } catch (Throwable $e) {
            return Response::error('Error al anular pedido: ' . $e->getMessage(), 500);
        }
    }

    public function updateItem(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        try {
            $itemId = (int) ($args['itemId'] ?? $args['id']);
            $body = $request->getParsedBody() ?? [];
            $user = $request->getAttribute('user');

            $item = $this->repository->updateItem($itemId, $body, $user['id'] ?? null);

            return Response::success($item);
        } catch (\DomainException $e) {
            return Response::error($e->getMessage(), 422);
        } catch (Throwable $e) {
            return Response::error('Error al actualizar item: ' . $e->getMessage(), 500);
        }
    }

    public function deleteItem(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        try {
            $itemId = (int) ($args['itemId'] ?? $args['id']);
            $user = $request->getAttribute('user');

            $this->repository->deleteItem($itemId, $user['id'] ?? null);

            return Response::success(['message' => 'Item eliminado correctamente']);
        } catch (\DomainException $e) {
            return Response::error($e->getMessage(), 422);
        } catch (Throwable $e) {
            return Response::error('Error al eliminar item: ' . $e->getMessage(), 500);
        }
    }

    public function addItem(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        try {
            $id   = (int) $args['id'];
            $body = $request->getParsedBody() ?? [];
            $user = $request->getAttribute('user');

            if (!$this->repository->exists($id)) {
                return Response::error('Pedido no encontrado', 404);
            }

            $item = $this->repository->addItem($id, $body, $user['id'] ?? null);

            return Response::success($item, 201);
        } catch (\DomainException $e) {
            return Response::error($e->getMessage(), 422);
        } catch (Throwable $e) {
            return Response::error('Error al agregar item: ' . $e->getMessage(), 500);
        }
    }

    public function cambiarEstado(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        try {
            $id   = (int) $args['id'];
            $body = $request->getParsedBody() ?? [];
            $user = $request->getAttribute('user');

            $estadosValidos = [
                'presupuesto', 'aprobado', 'en_produccion',
                'terminado', 'entregado', 'cobrado', 'anulado',
            ];

            $nuevoEstado = $body['estado'] ?? '';

            if (!in_array($nuevoEstado, $estadosValidos, true)) {
                return Response::error(
                    'Estado inválido. Valores: ' . implode(', ', $estadosValidos),
                    422
                );
            }

            if (!$this->repository->exists($id)) {
                return Response::error('Pedido no encontrado', 404);
            }

            $pedido = $this->repository->cambiarEstado($id, $nuevoEstado, $body['nota'] ?? null, $user['id'] ?? null);

            return Response::success($pedido);
        } catch (\DomainException $e) {
            return Response::error($e->getMessage(), 422);
        } catch (Throwable $e) {
            return Response::error('Error al cambiar estado: ' . $e->getMessage(), 500);
        }
    }

    public function simularEntrega(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        try {
            $id = (int) $args['id'];
            if (!$this->repository->exists($id)) {
                return Response::error('Pedido no encontrado', 404);
            }

            $impactos = $this->repository->simularEntrega($id);
            return Response::success(['impactos' => $impactos]);
        } catch (Throwable $e) {
            return Response::error('Error al simular entrega: ' . $e->getMessage(), 500);
        }
    }

    public function itemsIndex(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        try {
            $params = $request->getQueryParams();
            $page      = max(1, (int) ($params['page']     ?? 1));
            $perPage   = min(1000, max(1, (int) ($params['per_page'] ?? 500)));
            $offset    = ($page - 1) * $perPage;

            $result = $this->repository->findAllItems($params, $perPage, $offset);

            $meta = array_intersect_key($result, ['saldo_entregado' => true]);
            return Response::paginated($result['data'], $result['total'], $page, $perPage, $meta);
        } catch (Throwable $e) {
            return Response::error('Error al obtener ítems: ' . $e->getMessage(), 500);
        }
    }

    public function cambiarEstadoItem(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        try {
            $id   = (int) $args['id'];
            $body = $request->getParsedBody() ?? [];
            $user = $request->getAttribute('user');

            $estadosValidos = [
                'presupuesto', 'aprobado', 'en_produccion',
                'terminado', 'entregado', 'cobrado', 'anulado',
            ];

            $nuevoEstado = $body['estado'] ?? '';

            if (!in_array($nuevoEstado, $estadosValidos, true)) {
                return Response::error('Estado inválido', 422);
            }

            // In repository, find item logic is inside cambiarEstadoItem directly
            $this->repository->cambiarEstadoItem($id, $nuevoEstado, $user['id'] ?? null);

            return Response::success(['message' => 'Estado actualizado']);
        } catch (\DomainException $e) {
            return Response::error($e->getMessage(), 422);
        } catch (Throwable $e) {
            return Response::error('Error al cambiar estado del ítem: ' . $e->getMessage(), 500);
        }
    }

    public function cambiarEstadoItemsBulk(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        try {
            $body = $request->getParsedBody();
            if (!is_array($body)) {
                $raw = (string) $request->getBody();
                $decoded = json_decode($raw, true);
                $body = is_array($decoded) ? $decoded : (is_object($body) ? (array) $body : []);
            }

            $user = $request->getAttribute('user');
            $ids = array_map('intval', $body['ids'] ?? []);
            $nuevoEstado = trim((string)($body['estado'] ?? ''));

            $estadosValidos = [
                'presupuesto', 'aprobado', 'en_produccion',
                'terminado', 'entregado', 'cobrado', 'anulado',
            ];

            if (empty($ids)) {
                return Response::error('No se seleccionaron ítems', 400);
            }

            if (!in_array($nuevoEstado, $estadosValidos, true)) {
                return Response::error('Estado inválido', 422);
            }

            sort($ids, SORT_NUMERIC);
            $this->db->beginTransaction();
            try {
                foreach (array_unique($ids) as $itemId) {
                    if ($itemId > 0) {
                        $this->repository->cambiarEstadoItem($itemId, $nuevoEstado, $user['id'] ?? null);
                    }
                }
                $this->db->commit();
            } catch (Throwable $error) {
                $this->db->rollBack();
                throw $error;
            }

            return Response::success([
                'message' => 'Estados actualizados correctamente',
                'count'   => count($ids),
            ]);
        } catch (\DomainException $e) {
            return Response::error($e->getMessage(), 422);
        } catch (Throwable $e) {
            return Response::error('Error al actualizar estados en lote: ' . $e->getMessage(), 500);
        }
    }
}
