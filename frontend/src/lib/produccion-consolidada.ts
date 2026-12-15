import type { PedidoItemFlattened, PedidoEstado } from '@/types'

export const ESTADOS_PRODUCCION = ['aprobado', 'en_produccion', 'terminado'] as const satisfies readonly PedidoEstado[]
type EstadoProduccion = typeof ESTADOS_PRODUCCION[number]

export const ETIQUETAS_PRODUCCION: Record<EstadoProduccion, string> = {
  aprobado: 'Pedido',
  en_produccion: 'En proceso',
  terminado: 'Terminado',
}

export function esEstadoProduccion(estado: PedidoEstado): estado is EstadoProduccion {
  return Object.hasOwn(ETIQUETAS_PRODUCCION, estado)
}

export type LineaProduccion = PedidoItemFlattened & { estado: EstadoProduccion }
type Grupo = {
  id: string
  producto: string
  imagen?: string | null
  cantidades: Record<EstadoProduccion, number>
  pedidos: Set<number>
  entrega: string | null
  archivos: Set<string>
  lineas: LineaProduccion[]
}

function fechaCorta(valor?: string | null): string | null {
  return valor?.match(/^\d{4}-\d{2}-\d{2}/)?.[0] || null
}

export function fechaProduccion(valor?: string | null) {
  return fechaCorta(valor)?.split('-').reverse().join('/') ?? '—'
}

export function consolidarProduccion(items: PedidoItemFlattened[]) {
  const grupos = new Map<string, Grupo>()
  for (const item of items) {
    if (!esEstadoProduccion(item.estado)) continue
    const id = item.producto_id ? `producto-${item.producto_id}` : `linea-${item.id}`
    const grupo = grupos.get(id) ?? {
      id,
      producto: item.producto_base_nombre || item.producto_nombre || item.descripcion || item.descripcion_custom || 'Artículo sin nombre',
      imagen: item.producto_imagen_url,
      cantidades: { aprobado: 0, en_produccion: 0, terminado: 0 },
      pedidos: new Set<number>(),
      entrega: null,
      archivos: new Set<string>(),
      lineas: [],
    }
    const cantidad = Math.round(Number(item.cantidad) * 100)
    if (!Number.isFinite(cantidad) || cantidad <= 0) continue
    const estado = item.estado
    grupo.cantidades[estado] += cantidad
    grupo.lineas.push({ ...item, estado })
    if (item.archivo_url?.trim()) grupo.archivos.add(item.archivo_url.trim())
    if (estado !== 'terminado') {
      grupo.pedidos.add(Number(item.pedido_id))
      const entrega = fechaCorta(item.fecha_entrega_estimada)
      if (entrega && (!grupo.entrega || entrega < grupo.entrega)) grupo.entrega = entrega
    }
    grupos.set(id, grupo)
  }

  return Array.from(grupos.values(), grupo => ({
    ...grupo,
    pedido: grupo.cantidades.aprobado / 100,
    enProceso: grupo.cantidades.en_produccion / 100,
    terminado: grupo.cantidades.terminado / 100,
    faltante: (grupo.cantidades.aprobado + grupo.cantidades.en_produccion) / 100,
    pedidosPendientes: grupo.pedidos.size,
  })).sort((a, b) => b.faltante - a.faltante ||
    (a.entrega ?? '9999').localeCompare(b.entrega ?? '9999') || a.producto.localeCompare(b.producto, 'es'))
}
