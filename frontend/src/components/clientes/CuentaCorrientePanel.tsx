import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import api from '@/lib/api'
import { formatARS } from '@/lib/cost-calculator'

type Linea = { id: number; pedido_id: number; numero_pedido: string; descripcion: string; estado: string; fecha: string; importe: number; aplicado: number; saldo: number }
type Imputacion = { item_id: number; pedido_id: number; numero_pedido: string | null; importe: number }
type Cobro = { id: number; fecha: string; importe: number; medio: string; referencia: string | null; sin_imputar: number; revertido: string | null; motivo_reversion: string | null; imputaciones: Imputacion[] }
type Cuenta = { ventas_total: number; total_por_entregar: number; activa: boolean; lineas: Linea[]; cobros: Cobro[]; saldo_entregado: number; saldo_por_entregar: number; a_favor: number }
type Preview = { aplicaciones: Record<string, number>; a_favor: number; confirmacion: string; orden_imputacion?: number[] }
type Modo = 'automatico' | 'pedido' | 'articulo' | 'favor'

const medios = { efectivo: 'Efectivo', transferencia: 'Transferencia', tarjeta: 'Tarjeta', mercado_pago: 'Mercado Pago', otro: 'Otro' }
const pesos = (centavos: number) => formatARS(centavos / 100)
const centavos = (input: string) => Math.round(Number(input) * 100)
function importeEnCentavos(input: string) {
  const valor = input.trim()
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(valor)) {
    return centavos(valor.replace(/\./g, '').replace(',', '.'))
  }
  return /^\d+([.,]\d{1,2})?$/.test(valor) ? centavos(valor.replace(',', '.')) : NaN
}

const inputClass = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm'
const buttonClass = 'rounded-lg bg-primary px-4 py-2 text-sm font-bold text-white disabled:opacity-50'
const secondaryClass = 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-bold text-slate-700 disabled:opacity-50'

function fechaLocal() {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Argentina/Buenos_Aires', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
}

function errorMessage(error: unknown) {
  return (error as { response?: { data?: { message?: string } } }).response?.data?.message ?? 'No se pudo completar la operación. Volvé a intentar.'
}

export function CuentaCorrientePanel({ clienteId, abrirCobro = false, compacto = false, pedidoId, itemId, onCobrado, onCancelar }: {
  clienteId: number; abrirCobro?: boolean; compacto?: boolean; pedidoId?: number; itemId?: number;
  onCobrado?: () => void; onCancelar?: () => void
}) {
  const endpoint = '/clientes/' + clienteId + '/cuenta-corriente'
  const queryClient = useQueryClient()
  const [params] = useSearchParams()
  const pedidoInicial = pedidoId ? String(pedidoId) : params.get('cobrarPedido') ?? ''
  const itemInicial = itemId ? String(itemId) : params.get('cobrarItem') ?? ''
  const { data, isPending, isError, error: errorDeCarga, refetch } = useQuery({
    queryKey: ['cuenta-corriente', clienteId],
    queryFn: async () => (await api.get<{ data: Cuenta }>(endpoint)).data.data,
  })
  const [saldos, setSaldos] = useState<Record<number, string>>({})
  const [revisada, setRevisada] = useState(false)
  const [revisarApertura, setRevisarApertura] = useState(false)
  const [mostrarCobro, setMostrarCobro] = useState(abrirCobro || Boolean(pedidoInicial || itemInicial))
  const [modo, setModo] = useState<Modo>(itemInicial ? 'articulo' : pedidoInicial ? 'pedido' : 'automatico')
  const [pedido, setPedido] = useState(pedidoInicial)
  const [item, setItem] = useState(itemInicial)
  const [importe, setImporte] = useState('')
  const [directo, setDirecto] = useState('')
  const [fecha, setFecha] = useState(fechaLocal)
  const [medio, setMedio] = useState<keyof typeof medios>('transferencia')
  const [referencia, setReferencia] = useState('')
  const [restoAutomatico, setRestoAutomatico] = useState(false)
  const [preview, setPreview] = useState<Preview>()
  const payload = useRef<Record<string, unknown>>({})
  const [reversion, setReversion] = useState<number>()
  const [motivo, setMotivo] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [mensaje, setMensaje] = useState('')
  const [error, setError] = useState('')
  const section = useRef<HTMLElement>(null)
  const campoImporte = useRef<HTMLInputElement>(null)
  const puedeIngresarCobro = Boolean(data && mostrarCobro && (!revisarApertura || data.activa))

  useEffect(() => {
    if (!isPending && window.location.hash === '#cuenta-corriente') section.current?.scrollIntoView({ block: 'start' })
  }, [isPending, pedidoInicial, itemInicial])

  useEffect(() => {
    if (puedeIngresarCobro) campoImporte.current?.focus()
  }, [puedeIngresarCobro])

  async function operar(action: () => Promise<void>) {
    setOcupado(true)
    setError('')
    setMensaje('')
    try {
      await action()
    } catch (failure) {
      setError(errorMessage(failure))
      await refetch()
    } finally {
      setOcupado(false)
    }
  }

  async function actualizar(mensaje: string) {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['cuenta-corriente', clienteId] }),
      queryClient.invalidateQueries({ queryKey: ['pedidos'] }),
      queryClient.invalidateQueries({ queryKey: ['pedido_items'] }),
      queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
    ])
    setMensaje(mensaje)
  }

  const importeTotal = importeEnCentavos(importe)
  const pendientes = data?.lineas.filter(linea => linea.saldo > 0) ?? []
  const entregados = pendientes.filter(linea => linea.estado === 'entregado')
  const pedidos = new Map(pendientes.map(linea => [String(linea.pedido_id), linea.numero_pedido]))
  const destino = pendientes.filter(linea => modo === 'pedido' ? String(linea.pedido_id) === pedido : String(linea.id) === item)
  const saldoDestino = destino.reduce((total, linea) => total + linea.saldo, 0)
  const modalidadDirecta = modo === 'pedido' || modo === 'articulo'
  const lineas = new Map(data?.lineas.map(linea => [String(linea.id), linea]))

  useEffect(() => {
    if (data?.activa && modalidadDirecta && saldoDestino > 0) {
      setImporte(actual => actual || String(saldoDestino / 100))
    }
  }, [data?.activa, modalidadDirecta, saldoDestino])

  function abrir(event: FormEvent) {
    event.preventDefault()
    void operar(async () => {
      await api.post(endpoint + '/apertura', {
        saldos: Object.fromEntries(entregados.map(linea => [linea.id, {
          original: linea.saldo,
          saldo: centavos(saldos[linea.id] ?? String(linea.saldo / 100)),
        }])),
      })
      setMostrarCobro(true)
      await actualizar('Cuenta corriente activada.')
    })
  }

  function preparar(event: FormEvent) {
    event.preventDefault()
    const total = importeTotal
    if (!Number.isSafeInteger(total) || total <= 0 || total > 999999999999) {
      setError('Ingresá un importe válido en pesos, por ejemplo 280.000 o 280000.')
      campoImporte.current?.focus()
      return
    }
    let restante = directo === '' ? Math.min(total, saldoDestino) : centavos(directo)
    if (modalidadDirecta && (restante <= 0 || restante > total || restante > saldoDestino || !destino.length)) {
      setError('Elegí un destino con saldo e indicá un importe que no lo supere.')
      return
    }
    const directas: Record<number, number> = {}
    if (modalidadDirecta) {
      for (const linea of destino) {
        if (restante === 0) break
        const parte = Math.min(restante, linea.saldo)
        directas[linea.id] = parte
        restante -= parte
      }
    }
    const body = {
      clave: crypto.randomUUID(), importe: total, fecha, medio, referencia, directas,
      usar_saldos_actuales: data?.activa === false,
      automatico: modo === 'automatico' || (modalidadDirecta && restoAutomatico),
    }
    void operar(async () => {
      const { data } = await api.post<{ data: Preview }>(endpoint + '/cobros', { ...body, preview: true })
      payload.current = body
      setPreview(data.data)
    })
  }

  function confirmar() {
    void operar(async () => {
      await api.post(endpoint + '/cobros', { ...payload.current, confirmacion: preview?.confirmacion })
      setPreview(undefined)
      setImporte('')
      setDirecto('')
      setReferencia('')
      setMostrarCobro(false)
      await actualizar('Cobro registrado.')
      onCobrado?.()
    })
  }

  return (
    <section ref={section} id="cuenta-corriente" className="scroll-mt-6 space-y-4 rounded-2xl border border-slate-100 bg-white p-4 card-shadow">
      {!compacto && <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-lg font-black text-slate-800">Cuenta corriente</h3>
        {data && <button type="button" className={buttonClass} onClick={() => { setMostrarCobro(!mostrarCobro); setPreview(undefined) }} disabled={ocupado}>
          {mostrarCobro ? 'Cerrar cobro' : 'Registrar cobro'}
        </button>}
      </div>}
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      {mensaje && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{mensaje}</p>}
      {isPending && <p className="text-sm text-slate-500">Cargando cuenta corriente…</p>}
      {isError && <div role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">
        <p className="mb-2">{errorMessage(errorDeCarga)}</p>
        <button type="button" className={secondaryClass} onClick={() => void refetch()}>Reintentar carga de la cuenta</button>
      </div>}
      {data && <>
        <div className="grid gap-2 sm:grid-cols-3">
          {[
            ['Ventas totales', data.ventas_total],
            ['Pendiente de entrega', data.total_por_entregar],
            ['Saldo por cobrar · Entregado', data.saldo_entregado],
          ].map(([label, amount]) => <div key={label} className="rounded-xl bg-slate-50 p-3">
            <p className="text-xs font-semibold text-slate-600">{label}</p><p className="text-lg font-black text-slate-900">{amount == null ? '—' : pesos(Number(amount))}</p>
          </div>)}
        </div>

        {data.a_favor > 0 && <p className="text-sm font-semibold text-emerald-800">Saldo a favor {pesos(data.a_favor)}</p>}

        {!data.activa && !preview && <button type="button" className="text-sm font-semibold text-primary underline-offset-4 hover:underline"
          aria-expanded={revisarApertura} disabled={ocupado} onClick={() => setRevisarApertura(!revisarApertura)}>
          {revisarApertura ? 'Ocultar saldos iniciales' : 'Revisar o ajustar saldos iniciales'}
        </button>}
        {!data.activa && revisarApertura && !preview && <form className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4" onSubmit={abrir}>
          <h4 className="font-bold text-slate-800">Revisar saldo inicial</h4>
          <p className="text-sm text-slate-700">Confirmá cuánto queda por cobrar de cada artículo ya entregado. Las marcas históricas de cobro se conservan.</p>
          {entregados.length === 0 && <p className="text-sm text-slate-700">El cliente no tiene artículos entregados pendientes de revisar.</p>}
          {entregados.map(linea => <label key={linea.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span>{linea.numero_pedido} · {linea.descripcion} <small>({pesos(linea.saldo)})</small></span>
            <input aria-label={'Saldo inicial de ' + linea.numero_pedido + ' ' + linea.descripcion} className={inputClass + ' max-w-36'} type="number" step="0.01" min="0" max={linea.saldo / 100} required
              value={saldos[linea.id] ?? String(linea.saldo / 100)} onChange={event => { setSaldos({ ...saldos, [linea.id]: event.target.value }); setRevisada(false) }} />
          </label>)}
          {entregados.length > 0 && <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={revisada} onChange={event => setRevisada(event.target.checked)} /> Revisé los saldos iniciales de este cliente
          </label>}
          <button className={buttonClass} disabled={ocupado || (entregados.length > 0 && !revisada)}>Activar y registrar cobro</button>
        </form>}

        {!compacto && data.activa && data.a_favor > 0 && data.saldo_entregado > 0 && (
          <button type="button" className={secondaryClass} disabled={ocupado} onClick={() => void operar(async () => {
            await api.post(endpoint + '/aplicar-credito')
            await actualizar('Saldo a favor imputado a las entregas pendientes más antiguas.')
          })}>Aplicar saldo a favor a entregas pendientes</button>
        )}

        {puedeIngresarCobro && <form onSubmit={preparar} className="space-y-3 rounded-2xl bg-slate-50 p-4">
          <h4 className="font-bold text-slate-800">Registrar cobro</h4>
          <fieldset disabled={ocupado || Boolean(preview)} className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm font-semibold">Importe en pesos<input ref={campoImporte} className={inputClass} type="text" inputMode="decimal" required placeholder="Ej. 280.000" value={importe} onChange={event => setImporte(event.target.value)} /></label>
            <label className="text-sm font-semibold">Fecha<input className={inputClass} type="date" required value={fecha} onChange={event => setFecha(event.target.value)} /></label>
            <label className="text-sm font-semibold">Medio<select className={inputClass} value={medio} onChange={event => setMedio(event.target.value as keyof typeof medios)}>
              {Object.entries(medios).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
            </select></label>
            <label className="text-sm font-semibold">Referencia <span className="font-normal">(opcional)</span><input className={inputClass} maxLength={250} value={referencia} onChange={event => setReferencia(event.target.value)} /></label>
            <label className="text-sm font-semibold sm:col-span-2">Imputar el cobro<select className={inputClass} value={modo} onChange={event => { setModo(event.target.value as Modo); setDirecto('') }}>
              <option value="automatico">Automático · De la entrega más antigua a la más nueva</option>
              <option value="pedido">A un pedido específico</option>
              <option value="articulo">A un artículo específico</option>
              <option value="favor">Dejar como saldo a favor</option>
            </select></label>
            {modo === 'automatico' && <p className="text-sm text-slate-600 sm:col-span-2">
              Se aplica al saldo entregado. Si sobra un importe, queda a favor del cliente.
            </p>}
            {modo === 'pedido' && <label className="text-sm font-semibold">Pedido<select required className={inputClass} value={pedidos.has(pedido) ? pedido : ''} onChange={event => { setPedido(event.target.value); setDirecto('') }}>
              <option value="">Elegir pedido</option>{Array.from(pedidos, ([id, numero]) => <option key={id} value={id}>{numero}</option>)}
            </select></label>}
            {modo === 'articulo' && <label className="text-sm font-semibold">Artículo<select required className={inputClass} value={destino.length ? item : ''} onChange={event => { setItem(event.target.value); setDirecto('') }}>
              <option value="">Elegir artículo</option>{pendientes.map(linea => <option key={linea.id} value={linea.id}>{linea.numero_pedido} · {linea.descripcion} · {pesos(linea.saldo)}</option>)}
            </select></label>}
            {modalidadDirecta && <>
              <label className="text-sm font-semibold">Importe al destino <span className="font-normal">({pesos(saldoDestino)} pendientes)</span>
                <input className={inputClass} type="number" min="0.01" step="0.01" max={Math.min(saldoDestino, (importeTotal || 0)) / 100} placeholder="Hasta cubrir su saldo" value={directo} onChange={event => setDirecto(event.target.value)} />
              </label>
              <label className="flex items-center gap-2 text-sm sm:col-span-2">
                <input type="checkbox" checked={restoAutomatico} onChange={event => setRestoAutomatico(event.target.checked)} /> Aplicar el resto a las entregas pendientes más antiguas
              </label>
            </>}
          </fieldset>
          {preview ? <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-3">
            <h5 className="font-bold text-slate-800">Distribución del cobro</h5>
            {(preview.orden_imputacion?.map(String) ?? Object.keys(preview.aplicaciones)).map(id => {
              const linea = lineas.get(id)
              const monto = preview.aplicaciones[id]
              return <p className="flex justify-between gap-3 text-sm" key={id}>
                <span>{linea?.numero_pedido} · {linea?.descripcion ?? 'Artículo ' + id}
                  {linea && <small className="block text-slate-600">{linea.saldo === monto ? 'Saldo cubierto' : 'Pago parcial'}</small>}
                </span>
                <strong>{pesos(monto)}</strong>
              </p>
            })}
            <p className="text-sm">Saldo a favor generado <strong>{pesos(preview.a_favor)}</strong></p>
            {!data.activa && <p className="text-sm text-slate-600">Al confirmar, se abre la cuenta con los saldos actuales y se respetan los cobros históricos.</p>}
            <div className="flex flex-wrap gap-2">
              {onCancelar && <button type="button" className={secondaryClass} disabled={ocupado} onClick={onCancelar}>Cancelar</button>}
              <button type="button" className={secondaryClass} disabled={ocupado} onClick={() => setPreview(undefined)}>Editar cobro</button>
              <button type="button" className={buttonClass} disabled={ocupado} onClick={confirmar}>Confirmar cobro</button>
            </div>
          </div> : <div className="flex justify-end gap-2">
            {onCancelar && <button type="button" className={secondaryClass} disabled={ocupado} onClick={onCancelar}>Cancelar</button>}
            <button className={buttonClass} disabled={ocupado}>Revisar imputación</button>
          </div>}
        </form>}

        {!compacto && (data.activa || data.cobros.length > 0) && <div className="space-y-3">
          <details open>
            <summary className="cursor-pointer font-bold text-slate-800">Artículos con saldo ({pendientes.length})</summary>
            <ul className="divide-y divide-slate-100">
              {pendientes.map(linea => <li key={linea.id} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
                <span><Link className="font-semibold text-primary" to={'/pedidos/' + linea.pedido_id}>{linea.numero_pedido}</Link> · {linea.descripcion}
                  <small className="block text-slate-600">{linea.estado === 'entregado' ? 'Entregado' : 'Por entregar'}{linea.aplicado > 0 && ' · Pagado ' + pesos(linea.aplicado)}</small></span>
                <strong>{pesos(linea.saldo)}</strong>
              </li>)}
            </ul>
          </details>
          <details open>
            <summary className="cursor-pointer font-bold text-slate-800">Historial de cobros ({data.cobros.length})</summary>
            {data.cobros.map(cobro => <div key={cobro.id} className="mt-2 rounded-xl border border-slate-200 p-3 text-sm">
              <details>
                <summary className="cursor-pointer"><strong>{pesos(cobro.importe)}</strong> · {cobro.fecha.split('-').reverse().join('/')} · {medios[cobro.medio as keyof typeof medios] ?? cobro.medio}{cobro.revertido && ' · Revertido'}</summary>
                {cobro.referencia && <p className="mt-2">{cobro.referencia}</p>}
                {cobro.imputaciones.map((a, index) => <p key={index} className="mt-1"><Link className="text-primary" to={'/pedidos/' + a.pedido_id}>{a.numero_pedido ?? 'Pedido ' + a.pedido_id}</Link> · {lineas.get(String(a.item_id))?.descripcion ?? 'Artículo ' + a.item_id} · {pesos(a.importe)}</p>)}
                {!cobro.revertido && cobro.sin_imputar > 0 && <p className="mt-1">Disponible a favor {pesos(cobro.sin_imputar)}</p>}
                {cobro.revertido ? <p className="mt-1">Motivo de reversión · {cobro.motivo_reversion}</p> :
                  <button type="button" className="mt-2 font-semibold text-red-700" disabled={ocupado} onClick={() => { setReversion(cobro.id); setMotivo('') }}>Revertir cobro</button>}
                {reversion === cobro.id && <form className="mt-2 space-y-2" onSubmit={event => {
                  event.preventDefault()
                  void operar(async () => {
                    await api.post(endpoint + '/cobros/' + cobro.id + '/reversion', { motivo })
                    setReversion(undefined)
                    await actualizar('Cobro revertido. Se actualizaron los saldos.')
                  })
                }}>
                  <label className="block">Motivo de la reversión<input required maxLength={250} className={inputClass} value={motivo} onChange={event => setMotivo(event.target.value)} /></label>
                  <div className="flex flex-wrap gap-2">
                    <button className={secondaryClass} disabled={ocupado}>Confirmar reversión</button>
                    <button type="button" className={secondaryClass} onClick={() => setReversion(undefined)}>Cancelar</button>
                  </div>
                </form>}
              </details>
            </div>)}
          </details>
        </div>}
      </>}
    </section>
  )
}
