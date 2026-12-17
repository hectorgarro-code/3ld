import { Link, useSearchParams } from 'react-router-dom'
import { Search } from 'lucide-react'
import { CuentaCorrientePanel } from '@/components/clientes/CuentaCorrientePanel'
import { useCliente, useClientes } from '@/hooks/useClientes'

export default function CobranzasPage() {
  const [params, setParams] = useSearchParams()
  const clienteId = Number(params.get('cliente'))
  const seleccionado = Number.isSafeInteger(clienteId) && clienteId > 0
  const busqueda = params.get('q') ?? ''
  const { data: cliente, isPending: cargandoCliente, isError: falloCliente, refetch: reintentarCliente } = useCliente(seleccionado ? clienteId : undefined)
  const { data, isPending, isError, refetch } = useClientes(
    { search: busqueda.trim() || undefined, per_page: 20 },
    { enabled: !seleccionado },
  )

  function buscar(value: string) {
    const next = new URLSearchParams(params)
    if (value) next.set('q', value)
    else next.delete('q')
    setParams(next, { replace: true })
  }

  function cambiarCliente(id?: number) {
    const next = new URLSearchParams(params)
    if (id) next.set('cliente', String(id))
    else next.delete('cliente')
    setParams(next)
  }

  if (seleccionado) {
    return <div className="mx-auto max-w-4xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          {cliente && <>
            <h2 className="text-xl font-black text-slate-800">{cliente.nombre}</h2>
            <Link to={'/clientes/' + clienteId} className="text-sm font-semibold text-primary">Ver ficha del cliente</Link>
          </>}
        </div>
        <button type="button" onClick={() => cambiarCliente()} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-bold">
          Cambiar cliente
        </button>
      </div>
      {cargandoCliente && <p role="status" className="text-sm text-slate-600">Cargando cliente…</p>}
      {falloCliente && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">
        No se pudo abrir el cliente. <button type="button" className="font-bold underline" onClick={() => void reintentarCliente()}>Reintentar</button>
      </p>}
      {cliente && <CuentaCorrientePanel key={clienteId} clienteId={clienteId} abrirCobro />}
    </div>
  }

  return <div className="mx-auto max-w-4xl space-y-4">
    <div>
      <h2 className="text-xl font-black text-slate-800">Elegí el cliente que te pagó</h2>
      <label className="relative mt-3 block">
        <Search aria-hidden="true" className="absolute left-3 top-3 h-5 w-5 text-slate-500" />
        <input autoFocus type="search" aria-label="Buscar cliente" placeholder="Buscar por nombre o contacto" value={busqueda}
          className="w-full rounded-xl border border-slate-200 bg-white py-3 pl-10 pr-3 text-sm focus:border-primary" onChange={event => buscar(event.target.value)} />
      </label>
    </div>
    {isPending && <p role="status" className="text-sm text-slate-600">Buscando clientes…</p>}
    {isError && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">
      No se pudo cargar la lista. <button type="button" className="font-bold underline" onClick={() => void refetch()}>Reintentar</button>
    </p>}
    {data?.data.length === 0 && <p className="text-sm text-slate-600">No se encontraron clientes.</p>}
    {data && <ul className="divide-y rounded-xl border border-slate-200 bg-white">
      {data.data.map(item => <li key={item.id}>
        <button type="button" onClick={() => cambiarCliente(item.id)} className="flex w-full items-center justify-between gap-3 p-3 text-left hover:bg-slate-50">
          <span><strong className="block text-slate-800">{item.nombre}</strong>
            {item.telefono && <span className="text-xs text-slate-600">{item.telefono}</span>}
          </span>
          <span className="rounded-lg bg-primary px-3 py-1.5 text-sm font-bold text-white">Cobrar</span>
        </button>
      </li>)}
    </ul>}
  </div>
}
