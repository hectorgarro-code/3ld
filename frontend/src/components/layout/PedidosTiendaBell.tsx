import { useState } from 'react'
import { Bell } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useAvisosPedidosTienda } from '@/hooks/usePedidosTienda'
import { formatARS } from '@/lib/cost-calculator'
import { formatDateTime } from '@/lib/utils'

export function PedidosTiendaBell({ userId }: { userId?: number }) {
  const [open, setOpen] = useState(false)
  const { data, isError, isPending } = useAvisosPedidosTienda(userId)
  const total = data?.total ?? 0

  return (
    <div className="relative" onKeyDown={(event) => {
      if (event.key === 'Escape') setOpen(false)
    }}>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-label={total > 0 ? 'Avisos de tienda, ' + total + ' pedidos pagados sin atender' : 'Avisos de pedidos de tienda'}
        aria-expanded={open}
        aria-controls={open ? 'avisos-pedidos-tienda' : undefined}
        className="relative flex h-9 w-9 items-center justify-center rounded-full bg-slate-50 text-slate-600 hover:bg-slate-100"
      >
        <Bell className="h-4 w-4" />
        {total > 0 && (
          <span aria-hidden="true" className="absolute -right-1 -top-1 rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-bold text-white">
            {total > 99 ? '99+' : total}
          </span>
        )}
      </button>
      {open && (
        <section id="avisos-pedidos-tienda" aria-label="Pedidos pagados sin atender"
          className="absolute right-[-2rem] top-12 z-50 w-[min(19rem,calc(100vw-1rem))] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl sm:right-0">
          <h2 className="border-b border-slate-100 px-4 py-3 text-sm font-extrabold text-slate-800">Pedidos pagados sin atender</h2>
          {isError && <p role="alert" className="px-4 py-3 text-sm text-rose-700">No se pudieron actualizar los avisos.</p>}
          {isPending && !isError && <p className="px-4 py-3 text-sm text-slate-600">Cargando avisos…</p>}
          {!isPending && !isError && total === 0 && <p className="px-4 py-3 text-sm text-slate-600">No hay pedidos pendientes de atención.</p>}
          <ul className="max-h-72 divide-y divide-slate-100 overflow-y-auto">
            {data?.pedidos.map((pedido) => (
              <li key={pedido.id}>
                <Link to={'/pedidos/' + pedido.id} onClick={() => setOpen(false)} className="block px-4 py-3 hover:bg-slate-50">
                  <span className="block text-sm font-bold text-slate-800">Nuevo pedido web · Pago acreditado</span>
                  <span className="block text-xs text-slate-600">{pedido.numero_pedido} · {formatARS(pedido.total)}</span>
                  <span className="block text-xs text-slate-500">{formatDateTime(pedido.fecha)}</span>
                </Link>
              </li>
            ))}
          </ul>
          <Link to="/pedidos/tienda" onClick={() => setOpen(false)}
            className="block border-t border-slate-100 px-4 py-3 text-sm font-bold text-primary hover:bg-slate-50">
            Abrir Pedidos tienda
          </Link>
        </section>
      )}
    </div>
  )
}
