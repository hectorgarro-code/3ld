export type ProductoTipo = 'impresion_3d' | 'ceramica' | 'juguete_educativo' | 'accesorio' | 'comprado' | 'fabricado' | 'compuesto'

export interface Categoria {
  id: number
  nombre: string
  descripcion?: string
  icono?: string
  imagen_url?: string | null
  es_destacada?: boolean | number
  parent_id?: number | null
  parent_nombre?: string | null
  path?: string
  subcategorias?: Categoria[]
  productos_count?: number
  created_at?: string
}

export interface ProductoPieza {
  combinable?: boolean
  id: string
  nombre: string
  precio: number
  precio_costo?: number
  medidas?: string
  imagen_url?: string
}

export interface ProductoPrecioCantidad {
  cantidad: number
  precio: number
}

export interface Producto {
  id: number
  nombre: string
  variante?: string
  sku?: string
  descripcion?: string
  tipo: ProductoTipo
  categoria_id?: number
  categoria_nombre?: string
  categoria?: Categoria
  categoria_secundaria_id?: number | null
  categoria_secundaria_nombre?: string | null
  precio_venta: number
  precio_costo?: number
  precio_mayorista?: number
  stock_actual: number
  stock_minimo: number
  imagen_url?: string
  imagenes?: string[]
  colores?: string[] | any
  piezas?: ProductoPieza[]
  figuras_por_kit?: number | null
  precios_cantidad?: ProductoPrecioCantidad[]
  estructura_precio_id?: number | null
  estructura_precio_nombre?: string | null
  activo: number // 1 o 0
  es_vendible: number
  es_insumo: number
  es_tienda?: number | boolean
  sync_mercadolibre?: number | boolean
  subcategoria?: string
  precio_oferta?: number | null
  peso_gramos?: number
  horas_impresion?: number
  alto_mm?: number
  ancho_mm?: number
  profundidad_mm?: number
  dimensiones?: string
  archivo_url?: string
  seo_title?: string
  seo_description?: string
  created_at: string
  updated_at: string
}

export interface MovimientoStock {
  id: number
  producto_id: number
  cantidad: number
  tipo_movimiento: 'ajuste_manual' | 'venta' | 'compra' | 'produccion' | 'devolucion' | 'anulacion_venta'
  referencia_id?: number
  notas?: string
  created_at: string
}
