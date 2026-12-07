import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, Search } from 'lucide-react'
import { usePedidos } from '@/hooks/usePedidos'
import { useAuthStore } from '@/store/authStore'
import { useAvisosPedidosTienda } from '@/hooks/usePedidosTienda'
import { estadoPagoTienda } from '@/lib/pedidos-tienda'
import { cn, formatDateTime } from '@/lib/utils'
import { formatARS } from '@/lib/cost-calculator'

const vistas = [
  { id: 'sin_atender', label: 'Pagados sin atender' },
  { id: 'pagados', label: 'Todos los pagados' },
  { id: 'pendientes', label: 'Otros estados de pago' },
] as const

export default function PedidosTiendaPage() {
  const [vista, setVista] = useState<(typeof vistas)[number]['id']>('sin_atender')
  const [filtro, setFiltro] = useState('')
  const [pagina, setPagina] = useState(1)
  const usuario = useAuthStore((state) => state.user?.id)
  const avisos = useAvisosPedidosTienda(usuario)
  const lista = usePedidos({ origen: 'tienda', bandeja: vista, search: filtro.trim(), page: pagina, per_page: 30 })
  const pedidos = lista.data?.data ?? []
  const paginas = Math.max(1, lista.data?.meta?.last_page ?? 1)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Vistas de pedidos de tienda" className="flex flex-wrap gap-2">
          {vistas.map(({ id, label }) => (
            <button key={id} type="button" aria-pressed={vista === id} onClick={() => { setVista(id); setPagina(1) }}
              className={cn('rounded-lg border px-3 py-2 text-sm font-bold', vista === id
                ? 'border-primary bg-primary text-white'
                : 'border-slate-200 bg-white text-slate-700 hover:border-primary')}>
              {label}{id === 'sin_atender' && avisos.data ? ' (' + avisos.data.total + ')' : ''}
            </button>
          ))}
        </nav>
        <Link to="/pedidos" className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-bold text-slate-700 hover:border-primary">
          Ventas del local
        </Link>
      </div>
      <label className="relative block max-w-lg">
        <span className="sr-only">Buscar pedido o cliente</span>
        <Search className="absolute left-3 top-3 h-4 w-4 text-slate-500" />
        <input type="search" placeholder="Buscar pedido o cliente…" value={filtro}
          onChange={(event) => { setFiltro(event.target.value); setPagina(1) }}
          className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-3 text-sm text-slate-800" />
      </label>
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        {lista.isError && (
          <p role="alert" className="p-4 text-sm text-rose-700">No se pudieron cargar los pedidos. <button type="button" className="font-bold underline" onClick={() => void lista.refetch()}>Reintentar</button></p>
        )}
        {lista.isPending && <p role="status" className="p-4 text-sm text-slate-600">Cargando pedidos…</p>}
        {!lista.isPending && !lista.isError && pedidos.length === 0 && <p className="p-4 text-sm text-slate-600">
          {vista === 'sin_atender' && !filtro.trim() ? 'Estás al día. No hay pedidos pagados sin atender.' : 'No se encontraron pedidos para esta vista.'}
        </p>}
        {pedidos.length > 0 && (
          <div className="overflow-auto">
            <table className="w-full min-w-[690px] text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-bold text-slate-600">
                <tr>{['Pedido y fecha', 'Comprador', 'Pago', 'Entrega', 'Total', 'Atención'].map((label) => <th key={label} scope="col" className="px-4 py-3">{label}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pedidos.map((pedido) => (
                  <tr key={pedido.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <Link to={'/pedidos/' + pedido.id} className="inline-flex items-center gap-1 font-bold text-primary">
                        {pedido.numero_pedido}<ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                      <p className="text-xs text-slate-600">{formatDateTime(pedido.created_at)}</p>
                    </td>
                    <td className="px-4 py-3 text-slate-800">{pedido.comprador_tienda || pedido.cliente_nombre || 'Sin nombre'}</td>
                    <td className="px-4 py-3">
                      <span className={pedido.mercadopago_status === 'approved' ? 'font-semibold text-emerald-700' : 'text-slate-700'}>
                        {estadoPagoTienda(pedido.mercadopago_status)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-700">{pedido.entrega_tienda || 'Sin datos'}</td>
                    <td className="whitespace-nowrap px-4 py-3 font-semibold text-slate-800">{formatARS(pedido.total)}</td>
                    <td className="px-4 py-3 text-slate-700">
                      {pedido.atendido_at ? 'Atendido' : pedido.estado === 'entregado' ? 'Entregado'
                        : pedido.mercadopago_status === 'approved' ? (pedido.estado === 'anulado' ? 'Revisar anulación' : 'Por atender') : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {(pagina > 1 || paginas > 1) && (
          <div className="flex items-center justify-end gap-3 border-t border-slate-100 p-3 text-sm">
            <button type="button" disabled={pagina === 1} onClick={() => setPagina(pagina - 1)} className="font-bold text-primary disabled:opacity-40">Anterior</button>
            <span>{pagina} / {paginas}</span>
            <button type="button" disabled={pagina >= paginas} onClick={() => setPagina(pagina + 1)} className="font-bold text-primary disabled:opacity-40">Siguiente</button>
          </div>
        )}
      </div>
    </div>
  )
}
