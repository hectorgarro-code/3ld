import { CheckCircle, MessageCircle } from 'lucide-react'
import { useMarcarPedidoAtendido } from '@/hooks/usePedidosTienda'
import { formatARS } from '@/lib/cost-calculator'
import { formatDateTime } from '@/lib/utils'
import { estadoPagoTienda } from '@/lib/pedidos-tienda'
import type { Pedido } from '@/types'

function numeroWhatsApp(telefono?: string) {
  if (!telefono) return ''
  const digits = telefono.replace(/\D/g, '')
  if (/^\+/.test(telefono) && digits.length >= 8) return digits
  if (/^549\d{10}$/.test(digits)) return digits
  if (/^54\d{10}$/.test(digits)) return '549' + digits.slice(2)
  if (/^\d{10}$/.test(digits)) return '549' + digits
  if (/^0\d{10}$/.test(digits)) return '549' + digits.slice(1)
  return ''
}

export function PedidoTiendaFicha({ pedido }: { pedido: Pedido }) {
  const compra = pedido.compra_tienda
  const whatsapp = numeroWhatsApp(compra?.telefono)
  const atender = useMarcarPedidoAtendido()
  const pagado = pedido.mercadopago_status === 'approved'
  const mostrarAtender = pagado && !pedido.atendido_at && pedido.estado !== 'entregado'

  return (
    <section aria-label="Datos del pedido web" className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-extrabold text-slate-900">Pedido tienda</h3>
          <p className="text-xs text-slate-600">Ingresó el {formatDateTime(pedido.created_at)}</p>
        </div>
        {mostrarAtender && (
          <button type="button" onClick={() => atender.mutate(pedido.id)} disabled={atender.isPending}
            className="inline-flex items-center gap-2 rounded-lg bg-primary px-3 py-2 text-sm font-bold text-white disabled:opacity-50">
            <CheckCircle className="h-4 w-4" />
            {atender.isPending ? 'Guardando…' : 'Marcar como atendido'}
          </button>
        )}
        {pedido.atendido_at && <p className="text-sm font-semibold text-emerald-700">Atendido el {formatDateTime(pedido.atendido_at)}</p>}
      </div>
      {atender.isError && <p role="alert" className="text-sm text-rose-700">No se pudo marcar este pedido. Volvé a intentar.</p>}
      {pedido.estado === 'cobrado' && pagado && <p className="rounded-lg bg-slate-100 p-2 text-sm text-slate-800">
        Este pedido usa el estado histórico Cobrado. Si todavía falta fabricarlo, pasalo a Pedido para incluirlo en Producción.
      </p>}
      {pedido.estado === 'anulado' && pagado && <p className="rounded-lg bg-amber-100 p-2 text-sm font-bold text-amber-900">Revisar el cobro de este pedido anulado.</p>}
      {Number(pedido.stock_pendiente) === 1 && <p className="rounded-lg bg-amber-100 p-2 text-sm font-bold text-amber-900">Pago acreditado. El registro de inventario requiere revisión.</p>}
      <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="space-y-1">
          <dt className="text-sm font-bold text-slate-700">Datos ingresados por el comprador</dt>
          <dd className="text-sm text-slate-900">{compra?.nombre || 'Nombre sin registrar'}</dd>
          <dd className="text-sm text-slate-700">{compra?.telefono || 'Teléfono sin registrar'}</dd>
          {compra?.email && <dd className="break-words text-sm text-slate-700">{compra.email}</dd>}
          {whatsapp && (
            <dd><a href={'https://wa.me/' + whatsapp} target="_blank" rel="noreferrer"
              className="inline-flex items-center gap-1.5 py-1 text-sm font-bold text-emerald-700">
              <MessageCircle className="h-4 w-4" /> Abrir WhatsApp
            </a></dd>
          )}
        </div>
        <div className="space-y-1">
          <dt className="text-sm font-bold text-slate-700">Entrega</dt>
          <dd className="text-sm text-slate-900">{compra?.entrega || 'Sin datos de entrega'}</dd>
          {compra?.direccion && <dd className="text-sm text-slate-700">{compra.direccion}</dd>}
          {compra?.cp && <dd className="text-sm text-slate-700">Código postal {compra.cp}</dd>}
          {Number(compra?.costo_envio) > 0 && <dd className="text-sm text-slate-700">Envío {formatARS(Number(compra?.costo_envio))}</dd>}
        </div>
        <div className="space-y-1">
          <dt className="text-sm font-bold text-slate-700">Mercado Pago</dt>
          <dd className={pagado ? 'text-sm font-bold text-emerald-700' : 'text-sm font-bold text-slate-800'}>{estadoPagoTienda(pedido.mercadopago_status)}</dd>
          {pedido.mercadopago_payment_id && <dd className="break-all text-sm text-slate-700">Operación {pedido.mercadopago_payment_id}</dd>}
          {pedido.pago_at && <dd className="text-sm text-slate-700">{formatDateTime(pedido.pago_at)}</dd>}
          {pedido.aviso_enviado_at && <dd className="text-xs text-slate-600">Correo al taller aceptado por el servicio</dd>}
          {pagado && pedido.pago_at && !pedido.aviso_enviado_at && <dd className="text-xs text-amber-800">Correo al taller en cola{Number(pedido.aviso_intentos) > 0 ? ' · reintento pendiente' : ''}</dd>}
        </div>
      </dl>
      {compra?.notas && <div className="rounded-xl bg-slate-50 p-3">
        <h4 className="text-sm font-bold text-slate-700">Notas y personalización del cliente</h4>
        <p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-800">{compra.notas}</p>
      </div>}
    </section>
  )
}
