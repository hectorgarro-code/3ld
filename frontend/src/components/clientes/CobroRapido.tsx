import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { Search, UserRound, Wallet, X } from 'lucide-react'
import { CuentaCorrientePanel } from './CuentaCorrientePanel'
import { useCliente, useClientes } from '@/hooks/useClientes'
import { cn } from '@/lib/utils'
import { dialogHeader, dialogIconButton, dialogSurface } from '@/components/ui/dialogStyles'
import { toast } from '@/store/toastStore'

type DestinoCobro = { clienteId?: number; pedidoId?: number; itemId?: number }
const CobroContext = createContext<(destino?: DestinoCobro) => void>(() => {})

export function useCobroRapido() {
  return useContext(CobroContext)
}

export function CobroRapidoProvider({ children }: { children: ReactNode }) {
  const [destino, setDestino] = useState<DestinoCobro>()
  return <CobroContext.Provider value={(destino = {}) => setDestino(destino)}>
    {children}
    {destino && <CobroDialog destino={destino} cerrar={() => setDestino(undefined)} />}
  </CobroContext.Provider>
}

function CobroDialog({ destino, cerrar }: { destino: DestinoCobro; cerrar: () => void }) {
  const dialogo = useRef<HTMLDialogElement>(null)
  const [clienteId, setClienteId] = useState(destino.clienteId)
  const [buscar, setBuscar] = useState('')
  const clientes = useClientes({ search: buscar.trim() || undefined, per_page: 20 }, { enabled: !clienteId })
  const cliente = useCliente(clienteId)

  useEffect(() => {
    const dialog = dialogo.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])

  return <dialog ref={dialogo} onCancel={event => { event.preventDefault(); cerrar() }}
    aria-labelledby="titulo-cobro" className={cn(dialogSurface, 'max-w-2xl')}>
    <header className={dialogHeader}>
      <div className="flex min-w-0 items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-violet-500 to-violet-700 text-white shadow-sm">
          <Wallet size={19} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h2 id="titulo-cobro" className="text-lg font-extrabold text-slate-900">Nuevo cobro</h2>
          {cliente.data && <p className="truncate text-sm text-slate-600">{cliente.data.nombre}</p>}
        </div>
      </div>
      <button type="button" onClick={cerrar} aria-label="Cerrar cobro" className={dialogIconButton}><X size={19} aria-hidden="true" /></button>
    </header>
    <div className="space-y-4 p-4 sm:p-6">
      {!clienteId && <>
        <label className="block text-sm font-semibold">Cliente
          <span className="relative mt-1.5 block">
            <Search aria-hidden="true" size={17} className="pointer-events-none absolute left-3 top-3.5 text-slate-500" />
            <input autoFocus type="search" value={buscar} onChange={event => setBuscar(event.target.value)}
              placeholder="Buscar por nombre o contacto"
              className="min-h-11 w-full rounded-xl border border-slate-300 bg-slate-50 py-2 pl-10 pr-3 focus-visible:outline-2 focus-visible:outline-primary" />
          </span>
        </label>
        {clientes.isPending && <p role="status">Buscando clientes…</p>}
        {clientes.isError && <button type="button" className="underline" onClick={() => void clientes.refetch()}>Reintentar búsqueda</button>}
        {clientes.data?.data.length === 0 && <p>No se encontraron clientes.</p>}
        {Boolean(clientes.data?.data.length) && <ul className="grid gap-2">
          {clientes.data?.data.map(persona => <li key={persona.id}>
            <button type="button" onClick={() => setClienteId(persona.id)}
              className="flex min-h-12 w-full items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-left hover:border-violet-200 hover:bg-violet-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
              <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-violet-100 text-violet-700"><UserRound size={16} aria-hidden="true" /></span>
              <span className="min-w-0"><span className="block text-sm font-bold">{persona.nombre}</span>
                {persona.telefono && <small className="block text-slate-600">{persona.telefono}</small>}
              </span>
            </button>
          </li>)}
        </ul>}
      </>}
      {clienteId && !destino.clienteId && <button type="button" onClick={() => setClienteId(undefined)} className="text-sm font-semibold text-primary">Cambiar cliente</button>}
      {clienteId && <CuentaCorrientePanel key={clienteId} clienteId={clienteId} abrirCobro compacto
        pedidoId={destino.pedidoId} itemId={destino.itemId} onCancelar={cerrar} onCobrado={() => { toast('Cobro registrado', 'success'); cerrar() }} />}
    </div>
  </dialog>
}

export function sePuedeCobrar(estado?: string, saldo?: number, pagoWeb?: string | null) {
  return Boolean(estado && ['aprobado', 'en_produccion', 'terminado', 'entregado'].includes(estado)
    && pagoWeb !== 'approved' && (saldo === undefined || saldo > 0))
}
