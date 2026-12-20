<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Helpers\Response;
use App\Services\CuentaCorriente;
use DomainException;
use PDO;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Throwable;

final class CuentaCorrienteController
{
    public function __construct(private PDO $db) {}

    public function atender(ServerRequestInterface $request, int $clienteId, string $accion, int $cobroId = 0): ResponseInterface
    {
        try {
            $cliente = $this->db->prepare('SELECT id FROM clientes WHERE id = ?');
            $cliente->execute([$clienteId]);
            if (!$cliente->fetchColumn()) return Response::error('El cliente no existe.', 404);

            $cuenta = new CuentaCorriente($this->db);
            $cuenta->instalar();
            $body = (array) $request->getParsedBody();
            $user = $request->getAttribute('user');
            $usuario = isset($user['id']) ? (int) $user['id'] : null;

            if ($accion === 'cobrar') {
                return Response::success($cuenta->cobrar($clienteId, $body, $usuario));
            }
            if ($accion === 'anticipar') {
                return Response::success($cuenta->anticipar($clienteId, $body))->withHeader('Cache-Control', 'private, no-store');
            }
            if ($accion === 'abrir') $cuenta->abrir($clienteId, (array) ($body['saldos'] ?? []), $usuario);
            if ($accion === 'credito') $cuenta->aplicarCredito($clienteId);
            if ($accion === 'revertir') $cuenta->revertir($clienteId, $cobroId, (string) ($body['motivo'] ?? ''), $usuario);

            return Response::success($cuenta->resumen($clienteId))->withHeader('Cache-Control', 'private, no-store');
        } catch (DomainException $error) {
            return Response::error($error->getMessage(), 422);
        } catch (Throwable $error) {
            error_log('Cuenta corriente 3LD: ' . $error->getMessage());
            return Response::error('No se pudo completar la operación de cuenta corriente.', 500);
        }
    }
}
