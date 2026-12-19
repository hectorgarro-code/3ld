import { useState, useEffect } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { usePedidos, usePedidoItems } from '@/hooks/usePedidos'
import { useClientes } from '@/hooks/useClientes'
import { useFilterStore } from '@/store/filterStore'
import { formatARS } from '@/lib/cost-calculator'
import { cn } from '@/lib/utils'
import { Search, Package, Layers, Printer, Users, Factory } from 'lucide-react'
import type { PedidoEstado } from '@/types'
import { ProductoTableView } from '@/components/ventas/ProductoTableView'
import { PedidoCard } from '@/components/ventas/PedidoCard'
import { MultiSelectFilter } from '@/components/ui/MultiSelectFilter'
import { ProduccionConsolidada } from '@/components/ventas/ProduccionConsolidada'
import { ESTADOS_PRODUCCION, esEstadoProduccion } from '@/lib/produccion-consolidada'

const ESTADOS: { value: PedidoEstado; label: string; color: string }[] = [
  { value: 'presupuesto', label: 'Presupuesto', color: 'bg-slate-100 text-slate-700 border border-slate-200' },
  { value: 'aprobado', label: 'Pedido', color: 'bg-sky-100 text-sky-800 border border-sky-200' },
  { value: 'en_produccion', label: 'En proceso', color: 'bg-amber-100 text-amber-800 border border-amber-200' },
  { value: 'terminado', label: 'Terminado', color: 'bg-teal-100 text-teal-800 border border-teal-200' },
  { value: 'entregado', label: 'Entregado', color: 'bg-purple-100 text-purple-800 border border-purple-200' },
  { value: 'anulado', label: 'Anulado', color: 'bg-rose-100 text-rose-800 border border-rose-200' },
]

export default function VentasPage({ produccion = false }: { produccion?: boolean }) {
  const [params] = useSearchParams()
  const pedidoFiltrado = produccion ? Number(params.get('pedido')) || undefined : undefined
  const vista = produccion ? 'produccion' : params.get('vista') === 'pedido' ? 'pedido' : 'producto'
  const [origen, setOrigen] = useState<'no_tienda' | 'local' | 'sin_confirmar'>('no_tienda')
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search)
    }, 300)
    return () => clearTimeout(timer)
  }, [search])

  const { ventasEstados, ventasClientes, setVentasEstados, setVentasClientes } = useFilterStore()
  const { data: clientesData } = useClientes()
  const [ocultarCobrados, setOcultarCobrados] = useState(false)
  const estadosVentas = ventasEstados.filter(estado => estado !== 'cobrado')
  const filtrosCobranza = { listado_cobranza: 1, ocultar_cobrados: ocultarCobrados ? 1 : undefined } as const

  const pedidosQuery = usePedidos({
    origen,
    ...filtrosCobranza,
    all: true,
    estados: estadosVentas,
    cliente_ids: ventasClientes,
    search: debouncedSearch || undefined,
    enabled: vista === 'pedido',
  })

  const itemsQuery = usePedidoItems({
    origen,
    ...filtrosCobranza,
    all: true,
    estados: estadosVentas,
    cliente_ids: ventasClientes,
    search: debouncedSearch || undefined,
    enabled: vista === 'producto',
  })

  const [filtroProduccion, setFiltroProduccion] = useState<PedidoEstado[]>([])
  const [clientesProduccion, setClientesProduccion] = useState<number[]>([])
  const estadosProduccion = filtroProduccion.length ? filtroProduccion.filter(esEstadoProduccion) : [...ESTADOS_PRODUCCION]
  const produccionQuery = usePedidoItems({
    estados: estadosProduccion,
    pedido_id: pedidoFiltrado,
    solo_fabricacion: 1,
    cliente_ids: clientesProduccion,
    search: debouncedSearch || undefined,
    enabled: vista === 'produccion' && estadosProduccion.length > 0,
    all: true,
  })
  const isLoading = vista === 'pedido' ? pedidosQuery.isLoading : vista === 'produccion' ? produccionQuery.isLoading : itemsQuery.isLoading
  const nombreVista = vista === 'producto' ? 'Por Producto' : vista === 'pedido' ? 'Por Pedido' : 'Producción consolidada'
  const totalItems = vista === 'pedido' ? pedidosQuery.data?.data.length : vista === 'produccion' ? produccionQuery.data?.data.length : itemsQuery.data?.data.length
  const consultaVentas = vista === 'pedido' ? pedidosQuery : itemsQuery
  const totalPedidos = (pedidosQuery.data?.data ?? []).reduce(
    (suma, pedido) => suma + Math.sign(Number(pedido.total)) * Math.round(Math.abs(Number(pedido.total)) * 100),
    0,
  )
  const filtrosImpresion = produccion ? filtroProduccion : estadosVentas
  const clientesImpresion = produccion ? clientesProduccion : ventasClientes


  return (
    <div className="relative space-y-4 pb-4 lg:pb-24 print:space-y-2 print:!pb-0 print:w-full">
      {/* Estilos específicos de impresión en A4 Horizontal */}
      <style>{`
        @media print {
          @page {
            size: A4 landscape;
            margin: 8mm;
          }
          body {
            background: white !important;
            color: black !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .print-hidden, header, nav, aside, footer {
            display: none !important;
          }
          main {
            padding: 0 !important;
            margin: 0 !important;
            width: 100% !important;
            max-width: 100% !important;
            overflow: visible !important;
          }
          .card-shadow {
            box-shadow: none !important;
            border: none !important;
          }
        }
      `}</style>

      {/* Encabezado visible únicamente al imprimir con detalle de filtros */}
      <div className="hidden print:flex justify-between items-end border-b-2 border-slate-900 pb-2 mb-2 text-slate-900">
        <div>
          <h1 className="text-lg font-black uppercase tracking-wide">3LD · {produccion ? 'Producción consolidada' : 'Listado de ventas y pedidos'}</h1>
          <p className="text-[11px] text-slate-600 font-medium">
            Vista: {nombreVista}
            {filtrosImpresion.length > 0 && ` | Estados: ${filtrosImpresion.map(e => ESTADOS.find(x => x.value === e)?.label).filter(Boolean).join(', ')}`}
            {clientesImpresion.length > 0 && ` | Clientes: ${clientesImpresion.map(cid => clientesData?.data.find(c => c.id === cid)?.nombre).filter(Boolean).join(', ')}`}
            {!produccion && ocultarCobrados && ' | Entregados cobrados ocultos'}
            {search && ` | Búsqueda: "${search}"`}
          </p>
        </div>
        <div className="text-right text-[10px] text-slate-500 font-mono">
          <p>Fecha: {new Date().toLocaleDateString('es-AR')} {new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}</p>
          <p>{vista === 'pedido' ? 'Pedidos' : 'Artículos'}: {totalItems ?? 0}</p>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-4 print-hidden justify-between items-start sm:items-center">
        <nav aria-label="Vistas de ventas y producción" className="flex w-full flex-wrap gap-1 rounded-xl bg-white card-shadow p-1 sm:w-auto">
          {[
            { id: 'producto', label: 'Por Producto', to: '/pedidos', Icon: Layers },
            { id: 'pedido', label: 'Por Pedido', to: '/pedidos?vista=pedido', Icon: Package },
            { id: 'produccion', label: 'Producción consolidada', to: pedidoFiltrado ? `/produccion/consolidada?${params}` : '/produccion/consolidada', Icon: Factory },
          ].map(({ id, label, to, Icon }) => (
            <Link
              key={id}
              to={to}
              aria-current={vista === id ? 'page' : undefined}
              className={cn(
                'flex min-h-11 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
                vista === id ? 'bg-primary text-white' : 'text-slate-500 hover:bg-slate-50 hover:text-primary',
              )}
            >
              <Icon aria-hidden="true" className="size-4 shrink-0" />
              {label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {!produccion && <Link to="/pedidos/nuevo" className="inline-flex min-h-11 items-center justify-center rounded-xl bg-primary px-4 py-2 text-sm font-bold text-white hover:bg-primary-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">Nuevo pedido</Link>}
          <details className="relative z-30">
            <summary className="flex min-h-11 cursor-pointer items-center rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-primary">Más acciones</summary>
            <button type="button" disabled={isLoading || (!produccion && consultaVentas.isError) || search !== debouncedSearch} onClick={event => { event.currentTarget.closest('details')?.removeAttribute('open'); window.print() }}
              className="absolute right-0 mt-1 flex min-w-40 gap-2 rounded-lg border bg-white p-3 text-sm shadow-lg">
              <Printer size={16} /> Imprimir listado
            </button>
          </details>
        </div>
      </div>

      {/* Search */}
      <div className="relative print-hidden">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          type="search"
          placeholder={vista !== 'pedido' ? "Buscar por producto, cliente o pedido..." : "Buscar por cliente o número..."}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full rounded-xl border border-slate-100 bg-white card-shadow py-3 pl-10 pr-4 text-sm text-slate-800 placeholder-gray-500 outline-none transition-colors focus:border-primary"
        />
      </div>

      {/* Filtros Multi-Selección */}
      <div className="flex flex-wrap gap-3 pb-1 print-hidden items-center relative z-10">
        {!produccion && <select aria-label="Origen de las ventas" value={origen}
          onChange={(event) => setOrigen(event.target.value as typeof origen)}
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700">
          <option value="no_tienda">Local e histórico</option>
          <option value="local">POS y manual</option>
          <option value="sin_confirmar">Sin origen confirmado</option>
        </select>}
        {pedidoFiltrado && <Link to="/produccion/consolidada" className="text-sm font-semibold text-primary">Quitar filtro del pedido</Link>}
        <MultiSelectFilter
          label="Estado"
          options={produccion ? ESTADOS.filter(estado => esEstadoProduccion(estado.value)) : ESTADOS}
          selectedValues={produccion ? filtroProduccion : estadosVentas}
          onChange={(vals) => (produccion ? setFiltroProduccion : setVentasEstados)(vals as PedidoEstado[])}
        />

        <MultiSelectFilter
          label="Cliente"
          icon={<Users className="h-3.5 w-3.5" />}
          options={clientesData?.data.map(c => ({ label: c.nombre, value: c.id })) || []}
          selectedValues={produccion ? clientesProduccion : ventasClientes}
          onChange={(vals) => (produccion ? setClientesProduccion : setVentasClientes)(vals as number[])}
        />
        {!produccion && <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700">
          <input type="checkbox" checked={ocultarCobrados} onChange={event => setOcultarCobrados(event.target.checked)}
            className="size-4 accent-primary" />
          Ocultar entregados cobrados
        </label>}
      </div>

      {/* List */}
      {isLoading ? (
        <div className="space-y-3">
          {[...Array(5)].map((_, i) => (
            <div key={i} className="h-24 animate-pulse rounded-2xl bg-white card-shadow" />
          ))}
        </div>
      ) : vista === 'produccion' ? (
        produccionQuery.isError ? (
          <p role="alert" className="rounded-xl bg-white p-5 text-sm text-red-700">
            No se pudo cargar la producción consolidada.{' '}
            <button type="button" className="underline" onClick={() => void produccionQuery.refetch()}>Reintentar</button>
          </p>
        ) : <ProduccionConsolidada items={produccionQuery.data?.data ?? []} />
      ) : consultaVentas.isError ? (
        <p role="alert" className="rounded-xl bg-white p-5 text-sm text-red-700">
          No se pudo cargar el listado.{' '}
          <button type="button" className="underline" onClick={() => void consultaVentas.refetch()}>Reintentar</button>
        </p>
      ) : vista === 'producto' ? (
        itemsQuery.data?.data && itemsQuery.data.data.length > 0 ? (
          <div className="animate-in fade-in zoom-in-95 duration-200">
            <ProductoTableView key={JSON.stringify([origen, estadosVentas, ventasClientes, debouncedSearch, ocultarCobrados])}
              items={itemsQuery.data.data} />
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <Layers className="mb-3 h-12 w-12 text-gray-600" />
            <p className="text-base font-bold text-slate-500">Sin artículos</p>
            <p className="text-sm text-gray-600">No hay productos en este estado</p>
          </div>
        )
      ) : (
        pedidosQuery.data?.data && pedidosQuery.data.data.length > 0 ? (
          <div className="space-y-3">
            {pedidosQuery.data.data.map((pedido) => (
              <PedidoCard key={pedido.id} pedido={pedido} />
            ))}
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <Package className="mb-3 h-12 w-12 text-gray-600" />
            <p className="text-base font-bold text-slate-500">Sin pedidos</p>
            <p className="text-sm text-gray-600">No hay pedidos en este estado</p>
          </div>
        )
      )}
      {!produccion && consultaVentas.data && (vista === 'pedido' || totalItems === 0) && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-bold text-slate-800 print:break-inside-avoid print:rounded-none">
          <span>Total del listado</span>
          <strong className="tabular-nums">{formatARS(vista === 'pedido' ? totalPedidos / 100 : 0)}</strong>
        </div>
      )}
    </div>
  )
}
