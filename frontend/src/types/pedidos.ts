import type { Producto } from './productos'
import type { Cliente } from './clientes'
import type { User } from './auth'

export type PedidoEstado =
  | 'presupuesto'
  | 'aprobado'
  | 'en_produccion'
  | 'terminado'
  | 'entregado'
  | 'cobrado'
  | 'anulado'

export interface CobranzaPedido {
  saldo: number
  estado: 'cobrado' | 'parcial' | 'pendiente'
}

export interface PedidoItem {
  cobranza?: CobranzaPedido
  estado_operativo?: PedidoEstado
  id: number
  pedido_id: number
  producto_id?: number
  producto?: Producto
  producto_nombre?: string
  descripcion?: string
  descripcion_custom?: string
  cantidad: number
  precio_unit: number
  precio_unitario?: number
  descuento_pct?: number
  costo_unitario?: number
  subtotal: number
  estado: PedidoEstado
  notas?: string
  archivo_url?: string
}

export type PedidoOrigen = 'tienda' | 'pos' | 'manual' | 'sin_confirmar'

export interface CompraTienda {
  nombre: string
  telefono: string
  email: string
  entrega: string
  direccion?: string
  cp?: string
  notas?: string
  costo_envio?: number
}

export interface PedidoItemFlattened extends PedidoItem {
  origen?: PedidoOrigen
  producto_variante?: string
  producto_base_nombre?: string | null
  producto_imagen_url?: string | null
  pedido_notas?: string | null
  numero_pedido: string
  fecha_entrega_estimada?: string | null
  pedido_fecha?: string
  cliente_id?: number
  cliente_nombre?: string
  pedido_descuento_pct?: number
}

export interface PedidoHistorial {
  id: number
  pedido_id: number
  estado_anterior?: PedidoEstado
  estado_nuevo: PedidoEstado
  usuario?: User
  usuario_nombre?: string
  nota?: string
  notas?: string
  created_at: string
}

export interface Pedido {
  cobranza?: CobranzaPedido
  estado_operativo?: PedidoEstado
  cuenta_corriente_activa?: boolean
  id: number
  origen?: PedidoOrigen
  mercadopago_status?: string | null
  mercadopago_payment_id?: string | null
  pago_at?: string | null
  atendido_at?: string | null
  aviso_enviado_at?: string | null
  aviso_intentos?: number
  stock_pendiente?: number | null
  compra_tienda?: CompraTienda | null
  entrega_tienda?: string | null
  comprador_tienda?: string | null
  numero_pedido: string
  cliente_id: number
  cliente?: Cliente
  cliente_nombre?: string
  cliente_email?: string
  cliente_telefono?: string
  estado: PedidoEstado
  fecha_pedido?: string
  created_at: string
  fecha_entrega_estimada?: string
  fecha_entrega_real?: string
  items?: PedidoItem[]
  historial?: PedidoHistorial[]
  subtotal: number
  descuento_pct?: number
  descuento?: number
  impuesto_pct?: number
  total: number
  costo_total?: number
  items_sin_costo?: number
  margen_bruto?: number
  margen?: number
  notas?: string
  updated_at: string
}
