import { Fragment, useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, ExternalLink, Package } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { PedidoItemFlattened } from '@/types'
import { consolidarProduccion, ETIQUETAS_PRODUCCION, fechaProduccion } from '@/lib/produccion-consolidada'
import { resolveImageUrl } from '@/lib/utils'

const unidades = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 })
const cabecera = ['Producto', 'Pedido', 'En proceso', 'Terminado', 'Faltante', 'Pedidos pendientes', 'Próxima entrega', 'STL']
const celda = 'px-3 py-3 text-center tabular-nums print:px-1'

function archivoSeguro(archivo?: string) {
  if (!archivo?.trim()) return undefined
  try {
    const url = new URL(archivo.trim(), window.location.origin)
    return ['http:', 'https:'].includes(url.protocol) ? url.href : undefined
  } catch {
    return undefined
  }
}

function EnlaceSTL({ href }: { href: string }) {
  return <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-primary hover:underline">
    Abrir STL <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
  </a>
}

export function ProduccionConsolidada({ items }: { items: PedidoItemFlattened[] }) {
  const [abiertos, setAbiertos] = useState<Set<string>>(() => new Set())
  const grupos = useMemo(() => consolidarProduccion(items), [items])

  function alternar(id: string) {
    setAbiertos(actual => {
      const siguiente = new Set(actual)
      if (siguiente.has(id)) siguiente.delete(id)
      else siguiente.add(id)
      return siguiente
    })
  }

  if (!grupos.length) return <p className="rounded-xl bg-white p-6 text-center text-sm text-slate-600">No hay unidades en Pedido, En proceso o Terminado con estos filtros.</p>

  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white print:overflow-visible">
      <table className="w-full min-w-[850px] border-collapse text-sm text-slate-800 print:min-w-0 print:text-[10px]">
        <caption className="sr-only">Unidades de producción por producto</caption>
        <thead className="bg-slate-50 text-xs text-slate-700">
          <tr>
            {cabecera.map((titulo, index) => <th key={titulo} scope="col" className={index === 0 ? 'px-3 py-3 text-left' : celda + (index === 4 ? ' bg-indigo-100 text-indigo-900' : '')}>{titulo}</th>)}
            <th scope="col" className="w-12"><span className="sr-only">Detalle</span></th>
          </tr>
        </thead>
        <tbody>
          {grupos.map(grupo => {
            const abierto = abiertos.has(grupo.id)
            const archivos = [...new Set([...grupo.archivos].map(archivoSeguro).filter(Boolean))]
            const detalle = `detalle-produccion-${grupo.id}`
            return (
              <Fragment key={grupo.id}>
                <tr className="cursor-pointer border-t border-slate-100 hover:bg-slate-50 print:break-inside-avoid"
                  onClick={event => { if (!(event.target as HTMLElement).closest('a, button')) alternar(grupo.id) }}>
                  <th scope="row" className="px-3 py-3 text-left">
                    <div className="flex items-center gap-3">
                      {grupo.imagen
                        ? <img src={resolveImageUrl(grupo.imagen)} alt="" loading="lazy" className="h-10 w-10 shrink-0 rounded-lg object-cover print:hidden" />
                        : <Package className="h-6 w-6 shrink-0 text-slate-400 print:hidden" aria-hidden="true" />}
                      <div>{grupo.producto}{grupo.id.startsWith('linea-') && <span className="block text-xs font-normal text-slate-500">Sin producto vinculado</span>}</div>
                    </div>
                  </th>
                  <td className={celda}>{unidades.format(grupo.pedido)}</td>
                  <td className={celda}>{unidades.format(grupo.enProceso)}</td>
                  <td className={celda}>{unidades.format(grupo.terminado)}</td>
                  <td className={celda + ' bg-indigo-50 text-lg font-black text-indigo-900 print:text-xs'}>{unidades.format(grupo.faltante)}</td>
                  <td className={celda}>{grupo.pedidosPendientes}</td>
                  <td className={celda}>{fechaProduccion(grupo.entrega)}</td>
                  <td className={celda}>{archivos.length === 1 && archivos[0] ? <EnlaceSTL href={archivos[0]} /> : archivos.length > 1 ? 'Varios · ver detalle' : '—'}</td>
                  <td className="px-2 print:hidden">
                    <button type="button" aria-label={`${abierto ? 'Cerrar' : 'Ver'} detalle de ${grupo.producto}`} aria-expanded={abierto}
                      aria-controls={abierto ? detalle : undefined} onClick={() => alternar(grupo.id)}
                      className="rounded-lg p-2 text-primary hover:bg-indigo-50">
                      {abierto ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
                    </button>
                  </td>
                </tr>
                {abierto && <tr id={detalle} className="bg-slate-50">
                  <td colSpan={9} className="px-4 py-3">
                    <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
                      {grupo.lineas.map(linea => {
                        const archivo = archivoSeguro(linea.archivo_url)
                        const descripcion = linea.descripcion || linea.descripcion_custom
                        return <li key={linea.id} className="flex flex-wrap items-baseline gap-x-5 gap-y-1 px-3 py-2">
                          <Link to={`/pedidos/${linea.pedido_id}`} className="font-bold text-primary hover:underline">{linea.numero_pedido || `Pedido #${linea.pedido_id}`}</Link>
                          <span>{linea.cliente_nombre || 'Sin cliente'}</span>
                          <strong>{unidades.format(Number(linea.cantidad))} u. · {ETIQUETAS_PRODUCCION[linea.estado]}</strong>
                          <span>Entrega {fechaProduccion(linea.fecha_entrega_estimada)}</span>
                          {linea.producto_variante && <span>{linea.producto_variante}</span>}
                          {descripcion && descripcion !== grupo.producto && <span>{descripcion}</span>}
                          {archivo && <EnlaceSTL href={archivo} />}
                          {linea.notas && <p className="basis-full whitespace-pre-wrap text-slate-600">Notas del artículo · {linea.notas}</p>}
                          {linea.pedido_notas && <p className="basis-full whitespace-pre-wrap text-slate-600">Notas del pedido · {linea.pedido_notas}</p>}
                        </li>
                      })}
                    </ul>
                  </td>
                </tr>}
              </Fragment>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
