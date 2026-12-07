<?php

declare(strict_types=1);

namespace App\Services;

use Closure;
use PDO;

final class AvisosPedidosTienda
{
    public function __construct(
        private PDO $db,
        private array $config = [],
        private ?Closure $transport = null
    ) {}

    public function reintentarAlTerminarSolicitud(): void
    {
        $due = $this->db->query("SELECT 1 FROM pedido_origen WHERE aviso_enviado_at IS NULL AND aviso_proximo_at <= NOW() LIMIT 1");
        if (!$due->fetchColumn()) return;

        register_shutdown_function(function (): void {
            if (connection_aborted()) return;
            if (function_exists('fastcgi_finish_request')) fastcgi_finish_request();
            try {
                $this->enviarPendientes(2);
            } catch (\Throwable $e) {
                error_log('3LD: sigue pendiente el reintento de correo del taller.');
            }
        });
    }

    public function enviarPendientes(int $limit = 20): int
    {
        $limit = max(1, min(100, $limit));
        $ids = $this->db->query("SELECT o.pedido_id FROM pedido_origen o JOIN pedidos p ON p.id = o.pedido_id
            WHERE o.aviso_proximo_at <= NOW() AND o.aviso_enviado_at IS NULL AND p.mercadopago_status = 'approved'
            ORDER BY o.aviso_proximo_at, o.pedido_id LIMIT {$limit}")->fetchAll(PDO::FETCH_COLUMN);
        $accepted = 0;
        foreach ($ids as $id) $accepted += (int) $this->enviar((int) $id);
        return $accepted;
    }

    public function enviar(int $id): bool
    {
        $lock = $this->db->prepare('SELECT GET_LOCK(?, 0)');
        $name = '3ld-aviso-pedido-' . $id;
        $lock->execute([$name]);
        if ((int) $lock->fetchColumn() !== 1) return false;

        try {
            $stmt = $this->db->prepare("SELECT p.numero_pedido, p.total, o.aviso_intentos
                FROM pedido_origen o JOIN pedidos p ON p.id = o.pedido_id
                WHERE o.pedido_id = ? AND o.aviso_enviado_at IS NULL AND o.aviso_proximo_at <= NOW()
                AND p.mercadopago_status = 'approved'");
            $stmt->execute([$id]);
            $pedido = $stmt->fetch(PDO::FETCH_ASSOC);
            if (!$pedido) return false;

            $numero = $pedido['numero_pedido'];
            $total = number_format((float) $pedido['total'], 2, ',', '.');
            $subject = "Nuevo pedido web pagado {$numero} - 3LD";
            $message = "Mercado Pago acreditó el pedido {$numero} por \${$total}.\n\n"
                . "Abrí el pedido para revisar la compra y marcarla como atendida:\n"
                . "https://sistema.3ld.com.ar/pedidos/{$id}\n";
            $to = $this->config['pedido_alertas']['destino'] ?? (getenv('PEDIDOS_ALERTAS_DESTINO') ?: '3lddidacticos@gmail.com');
            $send = $this->transport ?? self::enviarCorreo(...);
            $accepted = $send($to, $subject, $message, $this->config);

            // Conserva los intentos fallidos en la cola con espera creciente.
            $minutes = min(360, 5 * (2 ** min(7, (int) $pedido['aviso_intentos'])));
            $sql = $accepted
                ? 'aviso_enviado_at = NOW(), aviso_proximo_at = NULL'
                : "aviso_proximo_at = DATE_ADD(NOW(), INTERVAL {$minutes} MINUTE)";
            $update = $this->db->prepare("UPDATE pedido_origen SET aviso_intentos = LEAST(65535, aviso_intentos + 1), {$sql}
                WHERE pedido_id = ?");
            $update->execute([$id]);
            if (!$accepted) error_log('3LD: correo de aviso pendiente para el pedido ' . $id);
            return $accepted;
        } finally {
            $release = $this->db->prepare('SELECT RELEASE_LOCK(?)');
            $release->execute([$name]);
        }
    }

    public static function enviarCorreo(string $to, string $subject, string $message, array $config): bool
    {
        $sender = $config['pedido_alertas']['remitente'] ?? (getenv('PEDIDOS_ALERTAS_REMITENTE') ?: 'ventas@3ld.com.ar');
        if (!filter_var($to, FILTER_VALIDATE_EMAIL) || !filter_var($sender, FILTER_VALIDATE_EMAIL)) return false;
        return @mail($to, $subject, $message, [
            'From' => "3LD <{$sender}>",
            'Reply-To' => $sender,
            'Content-Type' => 'text/plain; charset=UTF-8',
        ]);
    }
}
