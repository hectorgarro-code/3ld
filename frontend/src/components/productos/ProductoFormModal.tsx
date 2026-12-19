import { useEffect, useState, useMemo } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { X, Loader2, ImagePlus, Trash2, Plus, Sparkles, ExternalLink, Star, Upload, ChevronUp, ChevronDown, ArrowUp, ArrowDown } from 'lucide-react'
import api from '@/lib/api'
import type { Producto, ProductoPieza, Categoria } from '@/types'
import { compressImage } from '@/lib/imageUtils'
import { useCreateProducto, useUpdateProducto, useCategorias, useProductos } from '@/hooks/useProductos'
import { toast } from '@/store/toastStore'
import { cn } from '@/lib/utils'
import { StockHistory } from './StockHistory'
import { CostoImpresionModal } from './CostoImpresionModal'
import { MediaLibraryModal } from '@/components/media/MediaLibraryModal'
import { getKitFigureCount } from '@/lib/productKit'
import { PreciosCantidadManager } from './PreciosCantidadManager'

const productoSchema = z.object({
  nombre: z.string().min(1, 'El nombre es requerido'),
  variante: z.string().optional(),
  sku: z.string().optional(),
  tipo: z.enum(['impresion_3d', 'ceramica', 'juguete_educativo', 'accesorio', 'comprado', 'fabricado', 'compuesto']),
  categoria_id: z.number().optional().nullable(),
  categoria_secundaria_id: z.number().optional().nullable(),
  figuras_por_kit: z.number().int('Ingresá un número entero').min(0).max(10000).default(0),
  precio_venta: z.number().min(0, 'El precio no puede ser negativo'),
  precio_costo: z.number().min(0).optional(),
  precio_mayorista: z.number().min(0).optional().nullable(),
  precio_oferta: z.number().min(0).optional().nullable(),
  subcategoria: z.string().optional().nullable(),
  estado_stock: z.string().optional(),
  horas_impresion: z.number().min(0).optional(),
  peso_gramos: z.number().min(0).optional(),
  alto_mm: z.number().min(0).optional(),
  ancho_mm: z.number().min(0).optional(),
  profundidad_mm: z.number().min(0).optional(),
  stock_actual: z.number().min(0),
  stock_minimo: z.number().min(0),
  descripcion: z.string().optional(),
  archivo_url: z.string().optional().nullable(),
  seo_title: z.string().optional().nullable(),
  seo_description: z.string().optional().nullable(),
  es_vendible: z.boolean().default(true),
  es_insumo: z.boolean().default(false),
  es_tienda: z.boolean().default(false),
  sync_mercadolibre: z.boolean().default(false),
})

type ProductoForm = z.infer<typeof productoSchema>

interface Props {
  isOpen: boolean
  onClose: () => void
  producto?: Producto | null
  isDuplicate?: boolean
  initialImages?: string[]
}

const ALL_AVAILABLE_COLORS = [
  { name: 'Negro Mate', hex: '#1e293b' },
  { name: 'Blanco Puro', hex: '#f8fafc' },
  { name: 'Rojo Carmesí', hex: '#ef4444' },
  { name: 'Azul Cyan 3LD', hex: '#06b6d4' },
  { name: 'Dorado Seda', hex: '#eab308' },
  { name: 'Verde Pastel', hex: '#10b981' }
]

export function ProductoFormModal({ isOpen, onClose, producto, isDuplicate, initialImages }: Props) {
  const { data: categorias } = useCategorias()
  const createMutation = useCreateProducto()
  const updateMutation = useUpdateProducto()

  const [imagesBase64, setImagesBase64] = useState<string[]>([])
  const [selectedColors, setSelectedColors] = useState<string[]>([])
  const [mix, setMix] = useState(false)
  const [piezas, setPiezas] = useState<ProductoPieza[]>([])
  const [preciosCantidad, setPreciosCantidad] = useState<{ cantidad: number; precio: number }[]>([])
  const [estructuraPrecioId, setEstructuraPrecioId] = useState<number | null>(null)
  const [isCompressing, setIsCompressing] = useState(false)
  const [isGeneratingAi, setIsGeneratingAi] = useState(false)
  const [receta, setReceta] = useState<{insumo_id: number, cantidad: number, insumo_nombre?: string, precio_costo?: number, unidad_medida?: string}[]>([])
  const [activeTab, setActiveTab] = useState<'detalles' | 'historial'>('detalles')
  const [isCostoModalOpen, setIsCostoModalOpen] = useState(false)
  const [isMediaModalOpen, setIsMediaModalOpen] = useState(false)
  const [urlInput, setUrlInput] = useState('')

  const handleAddUrlImage = () => {
    const trimmed = urlInput.trim()
    if (!trimmed) return
    if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://') && !trimmed.startsWith('/')) {
      toast('Ingresá una URL válida (ej: https://...)', 'error')
      return
    }
    if (imagesBase64.length >= 5) {
      toast('Máximo 5 fotos por artículo', 'error')
      return
    }
    setImagesBase64(prev => [...prev, trimmed].slice(0, 5))
    setUrlInput('')
    toast('Foto agregada por enlace', 'success')
  }

  const { data: productosData } = useProductos({ per_page: 500 })
  const insumosDisponibles = productosData?.data?.filter(p => p.es_insumo === 1 && p.id !== producto?.id) || []

  const formattedCategoryOptions = useMemo(() => {
    if (!categorias) return []
    const roots = categorias.filter((c) => !c.parent_id)
    const childMap: Record<number, Categoria[]> = {}
    categorias.forEach((c) => {
      if (c.parent_id) {
        if (!childMap[c.parent_id]) childMap[c.parent_id] = []
        childMap[c.parent_id].push(c)
      }
    })

    const options: { id: number; displayName: string }[] = []
    roots.forEach((root) => {
      options.push({ id: root.id, displayName: `${root.icono || '📁'} ${root.nombre}` })
      const children = childMap[root.id] || []
      children.forEach((child) => {
        options.push({ id: child.id, displayName: `   └─ ${child.icono || '•'} ${child.nombre} (${root.nombre})` })
      })
    })

    const processedIds = new Set(options.map((o) => o.id))
    categorias.forEach((c) => {
      if (!processedIds.has(c.id)) {
        options.push({ id: c.id, displayName: c.path || c.nombre })
      }
    })

    return options
  }, [categorias])

  const isEditing = !!producto && !isDuplicate

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    getValues,
    watch,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(productoSchema),
    defaultValues: {
      nombre: '',
      variante: '',
      sku: '',
      tipo: 'impresion_3d',
      categoria_id: null,
      categoria_secundaria_id: null,
      figuras_por_kit: 0,
      precio_venta: 0,
      precio_costo: 0,
      precio_oferta: null,
      subcategoria: '',
      estado_stock: 'ready',
      horas_impresion: 0,
      peso_gramos: 0,
      alto_mm: 0,
      ancho_mm: 0,
      profundidad_mm: 0,
      stock_actual: 0,
      stock_minimo: 1,
      descripcion: '',
      archivo_url: '',
      seo_title: '',
      seo_description: '',
      es_vendible: true,
      es_insumo: false,
      es_tienda: false,
      sync_mercadolibre: false,
    },
  })

  const generateSKU = () => {
    return 'PRD-' + Math.random().toString(36).substring(2, 7).toUpperCase()
  }

  useEffect(() => {
    if (isOpen && producto) {
      const p = producto as any
      reset({
        nombre: isDuplicate ? `${producto.nombre} (Copia)` : producto.nombre,
        variante: producto.variante || '',
        sku: isDuplicate ? generateSKU() : (p.sku || ''),
        tipo: producto.tipo || 'impresion_3d',
        categoria_id: producto.categoria_id ? Number(producto.categoria_id) : null,
        categoria_secundaria_id: p.categoria_secundaria_id ? Number(p.categoria_secundaria_id) : null,
        figuras_por_kit: getKitFigureCount(p) ?? 0,
        precio_venta: Number(producto.precio_venta) || 0,
        precio_costo: Number(p.precio_costo) || 0,
        precio_mayorista: p.precio_mayorista != null && p.precio_mayorista !== '' ? Number(p.precio_mayorista) : null,
        precio_oferta: p.precio_oferta != null && p.precio_oferta !== '' ? Number(p.precio_oferta) : null,
        subcategoria: p.subcategoria || '',
        estado_stock: (Number(p.stock_actual) > 0) ? 'ready' : 'custom',
        horas_impresion: Number(p.horas_impresion) || 0,
        peso_gramos: Number(p.peso_gramos) || 0,
        alto_mm: Number(p.alto_mm) || 0,
        ancho_mm: Number(p.ancho_mm) || 0,
        profundidad_mm: Number(p.profundidad_mm) || 0,
        stock_actual: isDuplicate ? 0 : (Number(producto.stock_actual) || 0),
        stock_minimo: Number(producto.stock_minimo) || 0,
        descripcion: producto.descripcion || '',
        archivo_url: p.archivo_url || '',
        seo_title: p.seo_title || '',
        seo_description: p.seo_description || '',
        es_vendible: producto.es_vendible !== 0,
        es_insumo: producto.es_insumo === 1,
        es_tienda: Boolean(p.es_tienda),
        sync_mercadolibre: Boolean(p.sync_mercadolibre),
      })
      setReceta((producto as any).receta || [])
      let existing: string[] = []
      if (Array.isArray(p.imagenes) && p.imagenes.length > 0) {
        existing = p.imagenes
      } else if (typeof p.imagenes === 'string' && p.imagenes.trim()) {
        try {
          const parsed = JSON.parse(p.imagenes)
          if (Array.isArray(parsed)) existing = parsed
        } catch (e) {
          existing = [p.imagenes]
        }
      }
      if (existing.length === 0 && producto.imagen_url) {
        existing = [producto.imagen_url]
      }
      setImagesBase64(existing)

      let existingCol: string[] = []
      if (Array.isArray(p.colores)) {
        existingCol = p.colores
      } else if (typeof p.colores === 'string' && p.colores.trim()) {
        try {
          const parsed = JSON.parse(p.colores)
          if (Array.isArray(parsed)) existingCol = parsed
        } catch (e) {}
      }
      setSelectedColors(existingCol)

      let existingPiezas: ProductoPieza[] = []
      if (Array.isArray(p.piezas)) {
        existingPiezas = p.piezas
      } else if (typeof p.piezas === 'string' && p.piezas.trim()) {
        try {
          const parsed = JSON.parse(p.piezas)
          if (Array.isArray(parsed)) existingPiezas = parsed
        } catch (e) {}
      }
      setMix(existingPiezas.length > 0 && existingPiezas.every(p => p.combinable === true))
      setPiezas(existingPiezas)

      let existingPreciosCantidad: { cantidad: number; precio: number }[] = []
      if (Array.isArray(p.precios_cantidad)) {
        existingPreciosCantidad = p.precios_cantidad
      } else if (typeof p.precios_cantidad === 'string' && p.precios_cantidad.trim()) {
        try {
          const parsed = JSON.parse(p.precios_cantidad)
          if (Array.isArray(parsed)) existingPreciosCantidad = parsed
        } catch (e) {}
      }
      setPreciosCantidad(existingPreciosCantidad)
      setEstructuraPrecioId(p.estructura_precio_id ? Number(p.estructura_precio_id) : null)
    } else if (isOpen && !producto) {
      setSelectedColors([])
      setMix(false)
      setPiezas([])
      setPreciosCantidad([])
      setEstructuraPrecioId(null)
      const savedCatId = localStorage.getItem('last_categoria_id')
      const savedCatSecId = localStorage.getItem('last_categoria_secundaria_id')
      const savedSubcat = localStorage.getItem('last_subcategoria')
      reset({
        nombre: '',
        variante: '',
        sku: generateSKU(),
        tipo: localStorage.getItem('3ld_ultima_modalidad_articulo') === 'comprado' ? 'comprado' : 'impresion_3d',
        categoria_id: savedCatId ? parseInt(savedCatId, 10) : null,
        categoria_secundaria_id: savedCatSecId ? parseInt(savedCatSecId, 10) : null,
        figuras_por_kit: 0,
      precio_venta: 0,
        precio_costo: 0,
        precio_oferta: null,
        subcategoria: savedSubcat || '',
        estado_stock: 'custom',
        horas_impresion: 0,
        peso_gramos: 0,
        alto_mm: 0,
        ancho_mm: 0,
        profundidad_mm: 0,
        stock_actual: 0,
        stock_minimo: 1,
        descripcion: '',
        archivo_url: '',
        es_vendible: true,
        es_insumo: false,
        es_tienda: false,
        sync_mercadolibre: false,
      })
      setReceta([])
      if (initialImages && initialImages.length > 0) {
        setImagesBase64(initialImages.slice(0, 5))
      } else {
        setImagesBase64([])
      }
    }
    setActiveTab('detalles')
  }, [isOpen, producto, isDuplicate, initialImages, reset])

  // Recálculo automático de costo según gramos y horas ingresadas
  const watchedGramos = watch('peso_gramos')
  const watchedHoras = watch('horas_impresion')

  const handleRecalculateAutoCost = (g?: number, h?: number) => {
    const gramos = g ?? (getValues('peso_gramos') || 0)
    const horas = h ?? (getValues('horas_impresion') || 0)
    if (gramos > 0 || horas > 0) {
      const savedFil = parseFloat(localStorage.getItem('costo_filamento_kg_default') || '15000')
      const savedHora = parseFloat(localStorage.getItem('costo_hora_maquina_default') || '500')
      const autoCost = Math.round((gramos / 1000) * savedFil + horas * savedHora)
      setValue('precio_costo', autoCost)
      setValue('precio_venta', autoCost)
    }
  }

  const handleImageSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files
    if (!files || files.length === 0) return
    const remainingSlots = 5 - imagesBase64.length
    if (remainingSlots <= 0) {
      toast('Máximo 5 fotos por artículo', 'error')
      return
    }
    try {
      setIsCompressing(true)
      const compressedList: string[] = []
      const filesToProcess = Array.from(files).slice(0, remainingSlots)
      for (const file of filesToProcess) {
        const compressed = await compressImage(file)
        compressedList.push(compressed)
      }
      setImagesBase64((prev) => [...prev, ...compressedList].slice(0, 5))
    } catch (err) {
      toast('Error al procesar la imagen', 'error')
    } finally {
      setIsCompressing(false)
    }
  }

  const handleSetPrimary = (index: number) => {
    if (index === 0) return
    setImagesBase64((prev) => {
      const copy = [...prev]
      const [selected] = copy.splice(index, 1)
      return [selected, ...copy]
    })
  }

  const handleRemoveImage = (index: number) => {
    setImagesBase64((prev) => prev.filter((_, i) => i !== index))
  }

  const movePieza = (index: number, direction: 'up' | 'down') => {
    const targetIndex = direction === 'up' ? index - 1 : index + 1
    if (targetIndex < 0 || targetIndex >= piezas.length) return
    const copy = [...piezas]
    const [item] = copy.splice(index, 1)
    copy.splice(targetIndex, 0, item)
    setPiezas(copy)
  }

  const handleGenerateAiText = async () => {
    const currentName = getValues('nombre')
    const currentDesc = getValues('descripcion')
    if (!currentName && !currentDesc) {
      toast('Ingresá al menos el nombre del producto para generar con IA', 'error')
      return
    }
    try {
      setIsGeneratingAi(true)
      const res = await api.post('/ai/generate-text', { title: currentName, details: currentDesc })
      if (res.data?.success && res.data?.data) {
        if (res.data.data.title) setValue('nombre', res.data.data.title)
        if (res.data.data.description) setValue('descripcion', res.data.data.description)
        if (res.data.data.seo_title) setValue('seo_title', res.data.data.seo_title)
        if (res.data.data.seo_description) setValue('seo_description', res.data.data.seo_description)
        toast('Texto comercial y SEO generados con OpenAI', 'success')
      }
    } catch (err: any) {
      toast('Error al generar texto con IA', 'error')
    } finally {
      setIsGeneratingAi(false)
    }
  }

  const handleGenerateSeo = async () => {
    const currentName = getValues('nombre')
    const currentDesc = getValues('descripcion')
    if (!currentName) {
      toast('Ingresá al menos el nombre del producto', 'error')
      return
    }
    try {
      setIsGeneratingAi(true)
      const res = await api.post('/ai/generate-seo', { title: currentName, description: currentDesc })
      if (res.data?.success && res.data?.data) {
        if (res.data.data.seo_title) setValue('seo_title', res.data.data.seo_title)
        if (res.data.data.seo_description) setValue('seo_description', res.data.data.seo_description)
        toast('Título y descripción SEO generados con éxito', 'success')
      }
    } catch {
      toast('Error al generar SEO', 'error')
    } finally {
      setIsGeneratingAi(false)
    }
  }

  const onSubmit = async (data: ProductoForm) => {
    try {
      if (data.categoria_id) {
        localStorage.setItem('last_categoria_id', String(data.categoria_id))
      }
      if (data.categoria_secundaria_id) {
        localStorage.setItem('last_categoria_secundaria_id', String(data.categoria_secundaria_id))
      } else {
        localStorage.removeItem('last_categoria_secundaria_id')
      }
      if (data.subcategoria) {
        localStorage.setItem('last_subcategoria', data.subcategoria)
      }

      const payload = {
        ...data,
        figuras_por_kit: piezas.some(p => p.nombre.trim()) ? 0 : data.figuras_por_kit,
        colores: selectedColors,
        piezas: piezas.filter((p) => p.nombre.trim() !== '').map(p => mix
          ? { ...p, combinable: true, precio: Number(data.precio_venta) }
          : { ...p, combinable: undefined }),
        precios_cantidad: preciosCantidad
          .filter((pc) => Number(pc.cantidad) > 0 && Number(pc.precio) >= 0)
          .sort((a, b) => Number(a.cantidad) - Number(b.cantidad)),
        estructura_precio_id: estructuraPrecioId || null,
        categoria_id: data.categoria_id || undefined,
        categoria_secundaria_id: data.categoria_secundaria_id || null,
        variante: data.variante || undefined,
        archivo_url: data.archivo_url?.trim() || null,
        es_vendible: data.es_vendible ? 1 : 0,
        es_insumo: data.es_insumo ? 1 : 0,
        es_tienda: data.es_tienda ? 1 : 0,
        sync_mercadolibre: data.sync_mercadolibre ? 1 : 0,
        subcategoria: data.subcategoria?.trim() || null,
        precio_oferta: data.precio_oferta || null,
        estado_stock: (data.stock_actual > 0) ? 'ready' : 'custom',
      }

      if (receta.length > 0) {
        (payload as any).receta = receta
      } else {
        (payload as any).receta = []
      }

      const p: any = payload

      if (imagesBase64.length > 0) {
        p.imagenes = imagesBase64.slice(0, 5)
        p.imagen_base64 = imagesBase64[0]
      } else {
        p.imagenes = []
        p.imagen_base64 = null
      }

      if (producto && !isDuplicate) {
        await updateMutation.mutateAsync({ id: producto.id, payload: p })
        toast('Producto actualizado', 'success')
      } else {
        await createMutation.mutateAsync(p)
        localStorage.setItem('3ld_ultima_modalidad_articulo', data.tipo === 'comprado' ? 'comprado' : 'impresion_3d')
        toast('Producto creado', 'success')
      }
      onClose()
    } catch (error: any) {
      toast(error.message || 'Error al guardar el producto', 'error')
    }
  }

  // Atajo de teclado: Ctrl+G o Cmd+G para guardar sin scrollear
  useEffect(() => {
    if (!isOpen || activeTab !== 'detalles') return

    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === 'g' || e.key === 'G')) {
        e.preventDefault()
        if (!isSubmitting) {
          handleSubmit(onSubmit)()
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, activeTab, isSubmitting, handleSubmit, onSubmit])

  if (!isOpen) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-3xl border border-slate-100 bg-white shadow-2xl">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-100 bg-white/90 px-6 py-4 backdrop-blur">
          <div className="flex items-center gap-3">
            <h2 className="text-xl font-black text-slate-800">
              {isEditing ? 'Editar Producto' : isDuplicate ? 'Duplicar Producto' : 'Nuevo Producto'}
            </h2>
            <span className="hidden sm:inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-500 border border-slate-200" title="Atajo para guardar">
              <kbd className="font-mono">Ctrl</kbd>+<kbd className="font-mono">G</kbd>
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleSubmit(onSubmit)()}
              disabled={isSubmitting}
              className="flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-1.5 text-xs font-bold text-white shadow-sm hover:bg-primary-dark transition disabled:opacity-50"
              title="Guardar cambios (Ctrl+G)"
            >
              {isSubmitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Guardar
            </button>
            <button
              onClick={onClose}
              className="rounded-full p-2 text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-800"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {isEditing && (
          <div className="border-b border-slate-200 px-6">
            <nav className="-mb-px flex space-x-8">
              <button
                type="button"
                onClick={() => setActiveTab('detalles')}
                className={cn(
                  "whitespace-nowrap border-b-2 py-4 px-1 text-sm font-medium transition-colors outline-none",
                  activeTab === 'detalles'
                    ? "border-primary text-primary"
                    : "border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-700"
                )}
              >
                Detalles
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('historial')}
                className={cn(
                  "whitespace-nowrap border-b-2 py-4 px-1 text-sm font-medium transition-colors outline-none",
                  activeTab === 'historial'
                    ? "border-primary text-primary"
                    : "border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-700"
                )}
              >
                Historial de Stock
              </button>
            </nav>
          </div>
        )}

        <div className="p-6">
          {activeTab === 'detalles' ? (
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
              
              {/* Fotos del producto */}
              <div className="flex flex-col items-center justify-center space-y-3 bg-slate-50/70 p-4 rounded-2xl border border-slate-100">
                <div className="flex items-center justify-between w-full mb-1">
                  <span className="text-xs font-bold text-slate-700">Fotos del Producto ({imagesBase64.length}/5)</span>
                  <span className="text-[11px] text-slate-400">Podés guardar hasta 5 fotos</span>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-3 w-full">
                  {imagesBase64.map((img, idx) => (
                    <div key={idx} className={cn(
                      "relative group h-24 w-24 rounded-2xl border overflow-hidden shadow-sm transition-all",
                      idx === 0 ? "border-amber-400 ring-2 ring-amber-400/30" : "border-slate-200"
                    )}>
                      <img
                        src={img}
                        alt={`Foto ${idx + 1}`}
                        className="h-full w-full object-cover"
                        onError={(e) => {
                          const el = e.currentTarget
                          if (el.dataset.triedFallback) return
                          el.dataset.triedFallback = 'true'
                          const cur = el.src
                          if (cur.includes('/backend/public/uploads/')) {
                            el.src = cur.replace('/backend/public/uploads/', '/uploads/')
                          } else if (cur.includes('/uploads/') && !cur.includes('/backend/public/uploads/')) {
                            el.src = cur.replace('/uploads/', '/backend/public/uploads/')
                          }
                        }}
                      />
                      
                      {/* Acciones de la foto */}
                      <div className="absolute top-1 right-1 flex items-center gap-1 opacity-90 group-hover:opacity-100 transition-opacity">
                        {idx > 0 && (
                          <button
                            type="button"
                            onClick={() => handleSetPrimary(idx)}
                            className="h-6 w-6 rounded-full bg-slate-900/80 hover:bg-amber-500 text-white flex items-center justify-center shadow-md transition-colors"
                            title="Hacer foto principal"
                          >
                            <Star className="h-3 w-3" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleRemoveImage(idx)}
                          className="h-6 w-6 rounded-full bg-red-500 text-white flex items-center justify-center shadow-md hover:bg-red-600 transition-colors"
                          title="Eliminar foto"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>

                      {/* Badge Principal / Orden */}
                      {idx === 0 ? (
                        <span className="absolute bottom-1 left-1 bg-amber-500 text-white text-[9px] font-black px-1.5 py-0.5 rounded uppercase shadow-xs flex items-center gap-0.5">
                          <Star className="h-2.5 w-2.5 fill-white" /> Principal
                        </span>
                      ) : (
                        <span className="absolute bottom-1 left-1 bg-slate-900/70 text-white text-[9px] font-bold px-1.5 py-0.5 rounded shadow-xs">
                          Foto {idx + 1}
                        </span>
                      )}
                    </div>
                  ))}

                  {/* Botón para agregar más fotos (hasta 5) */}
                  {imagesBase64.length < 5 && (
                    <label className="relative group h-24 w-24 rounded-2xl border-2 border-dashed border-slate-300 bg-white hover:border-primary hover:bg-primary/5 flex flex-col items-center justify-center transition-colors cursor-pointer shadow-2xs">
                      {isCompressing ? (
                        <Loader2 className="h-6 w-6 animate-spin text-primary" />
                      ) : (
                        <>
                          <ImagePlus className="h-6 w-6 text-slate-400 group-hover:text-primary transition-colors" />
                          <span className="text-[10px] font-bold text-slate-500 group-hover:text-primary uppercase tracking-wider mt-1 text-center">
                            {imagesBase64.length > 0 ? '+ Foto' : 'Subir'}
                          </span>
                        </>
                      )}
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        className="hidden"
                        onChange={handleImageSelect}
                      />
                    </label>
                  )}
                </div>

                {imagesBase64.length < 5 && (
                  <div className="flex items-center gap-2 max-w-sm mx-auto pt-1 w-full">
                    <input
                      type="url"
                      placeholder="O pegar enlace directo de foto (https://...)"
                      value={urlInput}
                      onChange={(e) => setUrlInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          handleAddUrlImage()
                        }
                      }}
                      className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-800 outline-none focus:border-primary focus:bg-white"
                    />
                    <button
                      type="button"
                      onClick={handleAddUrlImage}
                      className="px-3 py-1.5 bg-slate-100 hover:bg-primary/10 text-slate-700 hover:text-primary rounded-xl text-xs font-bold transition flex items-center gap-1 border border-slate-200 shrink-0"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Agregar URL</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsMediaModalOpen(true)}
                      className="px-3 py-1.5 bg-cyan-50 hover:bg-cyan-100 text-cyan-700 rounded-xl text-xs font-black transition flex items-center gap-1 border border-cyan-200 shrink-0"
                    >
                      <Sparkles className="h-3.5 w-3.5 text-cyan-600" />
                      <span>Biblioteca Fotos & WebP</span>
                    </button>
                  </div>
                )}

                <MediaLibraryModal
                  isOpen={isMediaModalOpen}
                  onClose={() => setIsMediaModalOpen(false)}
                  onSelectImage={(url) => {
                    if (imagesBase64.length < 5) {
                      setImagesBase64((prev) => [...prev, url].slice(0, 5))
                      toast('Foto agregada desde la Biblioteca Multimedia', 'success')
                    } else {
                      toast('Máximo 5 fotos por artículo', 'error')
                    }
                  }}
                />

                <p className="text-[11px] text-slate-400 text-center">
                  {imagesBase64.length === 0
                    ? 'Subí fotos desde tu dispositivo (JPG, PNG) o pegá un enlace directo'
                    : `La foto con la estrella dorada es la portada que se ve en el catálogo.`}
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="md:col-span-2">
                  <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-500">
                    Nombre del Producto *
                  </label>
                  <input
                    {...register('nombre')}
                    className={cn(
                      "w-full rounded-xl border bg-slate-50 px-4 py-3 text-sm font-semibold text-slate-800 outline-none transition-colors",
                      errors.nombre ? "border-red-500/50" : "border-slate-200 focus:border-primary focus:bg-white"
                    )}
                    placeholder="Ej. Chop Primera Nacional"
                  />
                  {errors.nombre && <p className="mt-1 text-xs text-red-400">{errors.nombre.message}</p>}
                </div>
                <div>
                  <label htmlFor="modalidad-producto" className="block text-sm font-bold text-slate-700">Modalidad de venta</label>
                  <select
                    id="modalidad-producto"
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                    value={watch('tipo') === 'comprado' ? 'comprado' : 'impresion_3d'}
                    onChange={(event) => {
                      const tipo = event.target.value === 'comprado' ? 'comprado' : 'impresion_3d'
                      setValue('tipo', tipo, { shouldDirty: true })
                      if (!producto || isDuplicate) localStorage.setItem('3ld_ultima_modalidad_articulo', tipo)
                    }}
                  >
                    <option value="impresion_3d">Impresión 3D · admite pedidos sin stock</option>
                    <option value="comprado">Reventa · requiere stock disponible</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-500">
                    SKU / Código
                  </label>
                  <input
                    {...register('sku')}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-semibold text-slate-800 outline-none transition-colors focus:border-primary focus:bg-white"
                    placeholder="Opcional"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-500">
                    Categoría Principal
                  </label>
                  <select
                    {...register('categoria_id', {
                      setValueAs: v => v === "" ? null : parseInt(v, 10),
                      onChange: (e) => {
                        if (e.target.value) localStorage.setItem('last_categoria_id', e.target.value)
                      }
                    })}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-semibold text-slate-800 outline-none transition-colors focus:border-primary focus:bg-white"
                  >
                    <option value="">Ninguna</option>
                    {formattedCategoryOptions.map((c) => (
                      <option key={c.id} value={c.id}>{c.displayName}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center justify-between">
                    <span>Categoría Secundaria</span>
                    <span className="text-[10px] text-slate-400 font-medium">Mismo catálogo</span>
                  </label>
                  <select
                    {...register('categoria_secundaria_id', {
                      setValueAs: v => v === "" ? null : parseInt(v, 10),
                      onChange: (e) => {
                        if (e.target.value) localStorage.setItem('last_categoria_secundaria_id', e.target.value)
                      }
                    })}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-semibold text-slate-800 outline-none transition-colors focus:border-primary focus:bg-white"
                  >
                    <option value="">Ninguna (Sin categoría secundaria)</option>
                    {formattedCategoryOptions.map((c) => (
                      <option key={c.id} value={c.id}>{c.displayName}</option>
                    ))}
                  </select>
                  <p className="mt-1 text-[10px] text-slate-400">
                    Permite que el producto figure en dos listas o categorías a la vez (ej: DIDÁCTICOS &gt; MATEMÁTICA y JUEGOS Y JUGUETES).
                  </p>
                </div>

                <div className="md:col-span-2">
                  <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-500">
                    Etiquetas Adicionales / Momentos de Venta (Opcional)
                  </label>
                  <input
                    {...register('subcategoria', {
                      onChange: (e) => {
                        if (e.target.value) localStorage.setItem('last_subcategoria', e.target.value)
                      }
                    })}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-semibold text-slate-800 outline-none transition-colors focus:border-primary focus:bg-white"
                    placeholder="Ej. Día de la Madre, San Valentín, Souvenirs..."
                  />
                  <p className="mt-1 text-[10px] text-slate-400">
                    Palabras clave separadas por coma para optimizar la búsqueda en la tienda.
                  </p>
                </div>

                {/* Sección de Selección de Colores para Tienda */}
                <div className="md:col-span-2 bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                      🎨 Colores Disponibles (Tienda Web)
                    </label>
                    <span className="text-[10px] font-bold text-slate-400">
                      {selectedColors.length > 0 ? `${selectedColors.length} colores habilitados` : 'Ningún color (se ocultará el selector en la tienda)'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Marcá los colores disponibles para este producto. Si no seleccionás ninguno, en la tienda no se mostrarán opciones de color.
                  </p>
                  <div className="flex flex-wrap gap-2 pt-1">
                    {ALL_AVAILABLE_COLORS.map((c) => {
                      const isSelected = selectedColors.includes(c.name)
                      return (
                        <button
                          key={c.name}
                          type="button"
                          onClick={() => {
                            if (isSelected) {
                              setSelectedColors(selectedColors.filter((item) => item !== c.name))
                            } else {
                              setSelectedColors([...selectedColors, c.name])
                            }
                          }}
                          className={cn(
                            "flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer select-none",
                            isSelected
                              ? "border-cyan-500 bg-cyan-50 text-cyan-900 shadow-2xs ring-1 ring-cyan-500/40"
                              : "border-slate-200 bg-white text-slate-500 hover:bg-slate-100"
                          )}
                        >
                          <span className="w-3 h-3 rounded-full border border-slate-300 shrink-0" style={{ backgroundColor: c.hex }} />
                          <span>{c.name}</span>
                          {isSelected && <span className="text-cyan-600 font-black ml-0.5">✓</span>}
                        </button>
                      )
                    })}
                  </div>
                </div>

                {/* Sección de Piezas / Kit Configurable */}
                <div className="md:col-span-2 bg-indigo-50/60 p-4 rounded-2xl border border-indigo-200/80 space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-black uppercase tracking-wider text-indigo-950 flex items-center gap-1.5">
                      🧩 Piezas / Kit Configurable (Opcional)
                    </label>
                    <span className="text-[10px] font-bold text-indigo-600">
                      {piezas.length > 0 ? `${piezas.length} pieza(s) configurada(s)` : 'Sin piezas (Producto individual)'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600">
                    Si este producto se compone de varias piezas que el cliente puede seleccionar individualmente (ej. Sets de decoración, juegos con piezas opcionales), agregalas acá con su precio.
                  </p>
                  {!piezas.some(p => 'producto_id' in p && p.producto_id) && (
                    <label className="block rounded-xl border border-teal-200 bg-white p-3 text-sm font-bold text-teal-950">
                      <input type="checkbox" checked={mix} onChange={e => setMix(e.target.checked)} className="mr-2" />
                      Variantes combinables con precio por cantidad
                      <span className="mt-1 block text-xs font-normal">Cada variante usa el precio del artículo. La tienda suma las cantidades de todas las variantes para aplicar la escala.</span>
                    </label>
                  )}

                  <div className="my-3 rounded-xl border border-indigo-200 bg-white p-3">
                    <label htmlFor="figuras-por-kit" className="block text-sm font-bold text-slate-800">Figuras por kit completo</label>
                    <input id="figuras-por-kit" type="number" min="0" max="10000" step="1" inputMode="numeric"
                      disabled={piezas.length > 0} {...register('figuras_por_kit', { setValueAs: v => v === '' ? 0 : Number(v) })}
                      className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2 text-base disabled:bg-slate-100 sm:max-w-40" aria-describedby="figuras-kit-ayuda" />
                    <p id="figuras-kit-ayuda" className="mt-2 text-xs text-slate-600">Cantidad de figuras incluidas en el precio del kit completo. Usá 0 para un artículo individual. No modifica el precio ni el costo. Si ofrecés piezas a elección, usá el selector de piezas.</p>
                    {errors.figuras_por_kit && <p role="alert" className="mt-1 text-xs text-red-600">{errors.figuras_por_kit.message}</p>}
                  </div>

                  {piezas.length > 0 && (
                    <div className="space-y-2.5">
                      {piezas.map((pieza, idx) => (
                        <div key={pieza.id || idx} className="p-3 bg-white rounded-xl border border-indigo-100 shadow-2xs space-y-2">
                          <div className="flex items-center gap-2">
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span className="text-[11px] font-black text-indigo-700 bg-indigo-100 px-2 py-1 rounded-lg">
                                #{idx + 1}
                              </span>
                              <div className="flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200">
                                <button
                                  type="button"
                                  onClick={() => movePieza(idx, 'up')}
                                  disabled={idx === 0}
                                  className="p-1 hover:bg-white text-slate-600 hover:text-indigo-600 disabled:opacity-20 rounded transition cursor-pointer disabled:cursor-not-allowed"
                                  title="Subir de posición"
                                >
                                  <ArrowUp className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => movePieza(idx, 'down')}
                                  disabled={idx === piezas.length - 1}
                                  className="p-1 hover:bg-white text-slate-600 hover:text-indigo-600 disabled:opacity-20 rounded transition cursor-pointer disabled:cursor-not-allowed"
                                  title="Bajar de posición"
                                >
                                  <ArrowDown className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                            {pieza.imagen_url && (
                              <img src={pieza.imagen_url} alt={pieza.nombre} className="w-9 h-9 object-cover rounded-lg border border-slate-200 shrink-0" />
                            )}
                            <input
                              type="text"
                              placeholder="Nombre de la pieza / componente"
                              value={pieza.nombre}
                              onChange={(e) => {
                                const copy = [...piezas]
                                copy[idx].nombre = e.target.value
                                setPiezas(copy)
                              }}
                              className="flex-1 text-xs font-bold text-slate-800 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 outline-none focus:border-indigo-500"
                            />
                            <button
                              type="button"
                              onClick={() => setPiezas(piezas.filter((_, i) => i !== idx))}
                              className="p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors shrink-0"
                              title="Eliminar pieza"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                            <div>
                              <label className="block text-[10px] font-bold text-slate-500 mb-0.5">Precio Venta ($)</label>
                              <input
                                type="number"
                                placeholder="Venta ($)"
                                disabled={mix} value={mix ? watch('precio_venta') : pieza.precio}
                                onChange={(e) => {
                                  const copy = [...piezas]
                                  copy[idx].precio = parseFloat(e.target.value) || 0
                                  setPiezas(copy)
                                }}
                                className="w-full text-xs font-bold text-slate-800 bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 outline-none focus:border-indigo-500"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold text-slate-500 mb-0.5">Costo ($)</label>
                              <input
                                type="number"
                                placeholder="Costo ($)"
                                value={pieza.precio_costo ?? 0}
                                onChange={(e) => {
                                  const copy = [...piezas]
                                  copy[idx].precio_costo = parseFloat(e.target.value) || 0
                                  setPiezas(copy)
                                }}
                                className="w-full text-xs font-bold text-slate-800 bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 outline-none focus:border-indigo-500"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold text-slate-500 mb-0.5">Medidas / Dimensiones</label>
                              <input
                                type="text"
                                placeholder="Ej: 12 x 8 cm"
                                value={pieza.medidas || ''}
                                onChange={(e) => {
                                  const copy = [...piezas]
                                  copy[idx].medidas = e.target.value
                                  setPiezas(copy)
                                }}
                                className="w-full text-xs font-bold text-slate-800 bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 outline-none focus:border-indigo-500"
                              />
                            </div>
                            <div>
                              <div className="flex items-center justify-between mb-0.5">
                                <label className="block text-[10px] font-bold text-slate-500">Foto (Subir o Enlace)</label>
                                {pieza.imagen_url && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const copy = [...piezas]
                                      copy[idx].imagen_url = ''
                                      setPiezas(copy)
                                    }}
                                    className="text-[9px] text-red-500 hover:underline font-semibold"
                                  >
                                    Quitar
                                  </button>
                                )}
                              </div>
                              <div className="flex items-center gap-1.5">
                                {pieza.imagen_url && (
                                  <div className="relative h-7 w-7 rounded-lg overflow-hidden border border-indigo-200 shrink-0 bg-white shadow-2xs">
                                    <img src={pieza.imagen_url} alt="" className="h-full w-full object-cover" />
                                  </div>
                                )}
                                <input
                                  type="text"
                                  placeholder="https://... o subí foto"
                                  value={pieza.imagen_url?.startsWith('data:') ? '(Foto subida)' : (pieza.imagen_url || '')}
                                  onChange={(e) => {
                                    const copy = [...piezas]
                                    copy[idx].imagen_url = e.target.value
                                    setPiezas(copy)
                                  }}
                                  className="w-full min-w-0 text-[11px] font-medium text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 outline-none focus:border-indigo-500"
                                />
                                <label
                                  title="Subir foto para esta pieza"
                                  className="h-7 px-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-lg flex items-center justify-center cursor-pointer shrink-0 transition text-[10px] font-bold gap-1 active:scale-95"
                                >
                                  <Upload className="h-3 w-3" />
                                  <span>Subir</span>
                                  <input
                                    type="file"
                                    accept="image/*"
                                    className="hidden"
                                    onChange={async (e) => {
                                      const file = e.target.files?.[0]
                                      if (!file) return
                                      try {
                                        const compressed = await compressImage(file, 600, 600, 0.7)
                                        const copy = [...piezas]
                                        copy[idx].imagen_url = compressed
                                        setPiezas(copy)
                                        toast('Foto de pieza cargada', 'success')
                                      } catch (err) {
                                        toast('Error al procesar la imagen', 'error')
                                      }
                                    }}
                                  />
                                </label>
                              </div>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      const newPieza: ProductoPieza = {
                        id: 'pieza_' + Math.random().toString(36).substring(2, 7),
                        nombre: '',
                        precio: 0,
                        precio_costo: 0,
                        medidas: '',
                        imagen_url: ''
                      }
                      setPiezas([...piezas, newPieza])
                    }}
                    className="w-full py-2 bg-indigo-100/70 hover:bg-indigo-200/80 text-indigo-900 font-extrabold text-xs rounded-xl flex items-center justify-center gap-1.5 transition"
                  >
                    <Plus className="w-4 h-4" />
                    <span>+ Agregar Pieza / Componente al Set</span>
                  </button>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-500">
                    Precio de Venta (Minorista $) *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    {...register('precio_venta', { valueAsNumber: true })}
                    className={cn(
                      "w-full rounded-xl border bg-slate-50 px-4 py-3 text-sm font-semibold text-slate-800 outline-none transition-colors",
                      errors.precio_venta ? "border-red-500/50" : "border-slate-200 focus:border-primary focus:bg-white"
                    )}
                  />
                  {errors.precio_venta && <p className="mt-1 text-xs text-red-400">{errors.precio_venta.message}</p>}
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-extrabold uppercase tracking-wider text-indigo-700">
                    🏷️ Precio Mayorista ($)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    {...register('precio_mayorista', { setValueAs: v => v == null || v === "" || isNaN(v) ? null : parseFloat(v) })}
                    placeholder="Opcional (para clientes mayoristas)"
                    className="w-full rounded-xl border border-indigo-200 bg-indigo-50/30 px-4 py-3 text-sm font-semibold text-slate-800 outline-none transition-colors focus:border-indigo-500 focus:bg-white"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-500">
                    Precio Oferta / Tachado ($)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    {...register('precio_oferta', { setValueAs: v => v == null || v === "" || isNaN(v) ? null : parseFloat(v) })}
                    placeholder="Opcional (Ej. 12000)"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-semibold text-slate-800 outline-none transition-colors focus:border-primary focus:bg-white"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-500">
                    Costo ($)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    {...register('precio_costo', { valueAsNumber: true })}
                    onChange={(e) => {
                      const cost = parseFloat(e.target.value) || 0
                      setValue('precio_costo', cost)
                      setValue('precio_venta', Math.round(cost * 2))
                    }}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-semibold text-slate-800 outline-none transition-colors focus:border-primary focus:bg-white"
                  />
                </div>

                {/* Sección de Precios por Cantidad / Escalas por Volumen */}
                <div className="md:col-span-2">
                  <PreciosCantidadManager
                    value={preciosCantidad}
                    onChange={setPreciosCantidad}
                    estructuraPrecioId={estructuraPrecioId}
                    onEstructuraChange={setEstructuraPrecioId}
                    precioVentaActual={Number(watch('precio_venta')) || 0}
                  />
                </div>

                {/* Sección de Dimensiones, Peso y Horas */}
                <div className="md:col-span-2 bg-amber-50/50 p-4 rounded-2xl border border-amber-200/80 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black uppercase tracking-wider text-amber-900 flex items-center gap-1.5">
                      📐 Especificaciones Técnicas (3D)
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsCostoModalOpen(true)}
                      className="text-[11px] font-extrabold text-amber-900 bg-amber-200/80 hover:bg-amber-300 px-2.5 py-1 rounded-lg transition"
                    >
                      Calculadora de Costo 3D ⚡
                    </button>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                    <div>
                      <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-600">
                        Alto (mm)
                      </label>
                      <input
                        type="number"
                        step="any"
                        {...register('alto_mm', { valueAsNumber: true })}
                        className="w-full rounded-xl border border-amber-200 bg-white px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-amber-500"
                        placeholder="0"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-600">
                        Ancho (mm)
                      </label>
                      <input
                        type="number"
                        step="any"
                        {...register('ancho_mm', { valueAsNumber: true })}
                        className="w-full rounded-xl border border-amber-200 bg-white px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-amber-500"
                        placeholder="0"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-600">
                        Profundidad (mm)
                      </label>
                      <input
                        type="number"
                        step="any"
                        {...register('profundidad_mm', { valueAsNumber: true })}
                        className="w-full rounded-xl border border-amber-200 bg-white px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-amber-500"
                        placeholder="0"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-600">
                        Peso (gramos)
                      </label>
                      <input
                        type="number"
                        step="any"
                        {...register('peso_gramos', {
                          valueAsNumber: true,
                          onChange: (e) => handleRecalculateAutoCost(parseFloat(e.target.value) || 0, undefined)
                        })}
                        className="w-full rounded-xl border border-amber-200 bg-white px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-amber-500"
                        placeholder="0"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-600">
                        Horas (h)
                      </label>
                      <input
                        type="number"
                        step="any"
                        {...register('horas_impresion', {
                          valueAsNumber: true,
                          onChange: (e) => handleRecalculateAutoCost(undefined, parseFloat(e.target.value) || 0)
                        })}
                        className="w-full rounded-xl border border-amber-200 bg-white px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-amber-500"
                        placeholder="0"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Stock Actual
                    </label>
                    {(watch('stock_actual') || 0) > 0 ? (
                      <span className="text-[10px] font-black bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full flex items-center gap-1">
                        ⚡ En Stock
                      </span>
                    ) : (
                      <span className="text-[10px] font-black bg-cyan-100 text-cyan-800 px-2 py-0.5 rounded-full flex items-center gap-1">
                        🛠️ A Pedido
                      </span>
                    )}
                  </div>
                  <input
                    type="number"
                    {...register('stock_actual', { valueAsNumber: true })}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-semibold text-slate-800 outline-none transition-colors focus:border-primary focus:bg-white"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-500">
                    Stock Mínimo
                  </label>
                  <input
                    type="number"
                    {...register('stock_minimo', { valueAsNumber: true })}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-semibold text-slate-800 outline-none transition-colors focus:border-primary focus:bg-white"
                  />
                </div>
                
                <div className="md:col-span-2">
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Descripción
                    </label>
                    <button
                      type="button"
                      onClick={handleGenerateAiText}
                      disabled={isGeneratingAi}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-bold bg-cyan-50 text-cyan-700 hover:bg-cyan-100 rounded-lg border border-cyan-200 transition disabled:opacity-50"
                    >
                      {isGeneratingAi ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5 text-cyan-600" />
                      )}
                      <span>Generar con IA (OpenAI)</span>
                    </button>
                  </div>
                  <textarea
                    {...register('descripcion')}
                    rows={3}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-semibold text-slate-800 outline-none transition-colors focus:border-primary focus:bg-white resize-none"
                  />
                </div>

                {/* Sección SEO para Google */}
                <div className="md:col-span-2 bg-gradient-to-br from-indigo-50/70 via-blue-50/50 to-slate-50 p-4 rounded-2xl border border-blue-200/80 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black uppercase tracking-wider text-blue-900 flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-blue-600" />
                      Optimización SEO para Google & Buscadores
                    </span>
                    <button
                      type="button"
                      onClick={handleGenerateSeo}
                      disabled={isGeneratingAi}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold bg-blue-600 text-white hover:bg-blue-700 rounded-lg shadow-2xs transition disabled:opacity-50"
                    >
                      {isGeneratingAi ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Sparkles className="h-3 w-3" />
                      )}
                      <span>Generar SEO IA</span>
                    </button>
                  </div>

                  {/* Previsualización Snippet Google */}
                  <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-2xs space-y-1">
                    <span className="text-[11px] text-slate-500 block truncate">
                      https://3ld.com.ar › tienda › {watch('nombre') ? encodeURIComponent((watch('nombre') || '').toLowerCase().replace(/\s+/g, '-')) : 'producto'}
                    </span>
                    <h4 className="text-sm font-semibold text-blue-700 hover:underline cursor-pointer truncate">
                      {watch('seo_title') || (watch('nombre') ? `${watch('nombre')} | 3LD` : 'Título del producto en Google')}
                    </h4>
                    <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed">
                      {watch('seo_description') || (watch('descripcion') ? (watch('descripcion') || '').slice(0, 155) : 'Meta descripción atractiva para los resultados de búsqueda de Google...')}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-[11px] font-bold text-slate-700">Título SEO (Google)</label>
                        <span className={`text-[10px] font-bold ${(watch('seo_title')?.length || 0) > 60 ? 'text-amber-600' : 'text-slate-400'}`}>
                          {watch('seo_title')?.length || 0}/60 car.
                        </span>
                      </div>
                      <input
                        {...register('seo_title')}
                        placeholder="Ej: Cortante Galletita Nerf en 3D | 3LD"
                        className="w-full p-2.5 bg-white border border-blue-200 rounded-xl text-xs font-bold text-slate-900 focus:ring-2 focus:ring-blue-500 outline-none"
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-[11px] font-bold text-slate-700">Meta Descripción SEO</label>
                        <span className={`text-[10px] font-bold ${(watch('seo_description')?.length || 0) > 155 ? 'text-amber-600' : 'text-slate-400'}`}>
                          {watch('seo_description')?.length || 0}/155 car.
                        </span>
                      </div>
                      <textarea
                        {...register('seo_description')}
                        rows={2}
                        placeholder="Meta descripción que convence al usuario de hacer clic en Google..."
                        className="w-full p-2 bg-white border border-blue-200 rounded-xl text-xs font-medium text-slate-800 focus:ring-2 focus:ring-blue-500 outline-none resize-none"
                      />
                    </div>
                  </div>
                </div>

                <div className="md:col-span-2 bg-blue-50/50 p-3.5 rounded-2xl border border-blue-100">
                  <div className="flex items-center justify-between mb-1.5">
                    <div className="flex items-center gap-2">
                      <label className="text-xs font-bold uppercase tracking-wider text-blue-900">
                        Enlace del Archivo / STL
                      </label>
                      <span className="text-[10px] font-bold bg-blue-200/70 text-blue-800 px-2 py-0.5 rounded-full">
                        🔒 Uso Interno (Oculto al cliente)
                      </span>
                    </div>
                    {watch('archivo_url') && (
                      <a
                        href={watch('archivo_url')!}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-bold text-blue-600 hover:text-blue-800 hover:underline"
                      >
                        <ExternalLink className="h-3 w-3" />
                        Abrir enlace
                      </a>
                    )}
                  </div>
                  <input
                    {...register('archivo_url')}
                    className="w-full rounded-xl border border-blue-200 bg-white px-4 py-2.5 text-xs font-mono text-blue-700 outline-none transition-colors focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                    placeholder="https://makerworld.com/es/models/... o Google Drive / Dropbox"
                  />
                  <p className="mt-1 text-[11px] text-blue-600/80">
                    Al cargar desde MakerWorld se guarda automáticamente este link para que puedas descargar e imprimir el modelo cuando haya ventas.
                  </p>
                </div>
                
                <div className="md:col-span-2 flex flex-wrap gap-6 mt-2 border-t border-slate-100 pt-4">
                  <label className="flex items-center gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      {...register('es_vendible')}
                      className="w-5 h-5 rounded accent-primary bg-slate-50 border-slate-100"
                    />
                    <div>
                      <p className="text-sm font-bold text-slate-800">Se puede vender</p>
                      <p className="text-xs text-slate-400">Aparecerá en la pantalla de Ventas</p>
                    </div>
                  </label>

                  <label className="flex items-center gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      {...register('es_insumo')}
                      className="w-5 h-5 rounded accent-secondary bg-slate-50 border-slate-100"
                    />
                    <div>
                      <p className="text-sm font-bold text-slate-800">Es Insumo Interno</p>
                      <p className="text-xs text-slate-400">Materia prima o insumos (ej. Cajas)</p>
                    </div>
                  </label>

                  <label className="flex items-center gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      {...register('es_tienda')}
                      className="w-5 h-5 rounded accent-cyan-600 bg-slate-50 border-slate-100"
                    />
                    <div>
                      <p className="text-sm font-bold text-slate-800">🌐 Visible en Tienda Web</p>
                      <p className="text-xs text-slate-400">Publicar en catálogo (tienda.3ld.com.ar)</p>
                    </div>
                  </label>

                  <label className="flex items-center gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      {...register('sync_mercadolibre')}
                      className="w-5 h-5 rounded accent-amber-500 bg-slate-50 border-slate-100"
                    />
                    <div>
                      <p className="text-sm font-bold text-slate-800 flex items-center gap-1.5">
                        <span>🤝 Sincronizar con Mercado Libre</span>
                      </p>
                      <p className="text-xs text-slate-400">Habilita vinculación con publicaciones de MeLi</p>
                    </div>
                  </label>
                </div>
              </div>

              {/* RECETA / INSUMOS SECTION */}
              <div className="mt-6 border-t border-slate-100 pt-6">
                <div className="flex items-center justify-between mb-4">
                  <div>
                    <h3 className="text-sm font-black text-slate-800">Receta de Producción (Insumos)</h3>
                    <p className="text-xs text-slate-400">Agrega los insumos que componen este producto para descontarlos automáticamente al vender.</p>
                  </div>
                </div>

                {receta.length > 0 && (
                  <div className="space-y-2 mb-4">
                    {receta.map((item, index) => (
                      <div key={index} className="flex items-center justify-between bg-slate-50 p-3 rounded-xl border border-slate-100">
                        <div>
                          <p className="text-sm font-bold text-slate-700">{item.insumo_nombre || 'Insumo'}</p>
                          <p className="text-xs text-slate-400">Costo Ref: ${Number(item.precio_costo || 0).toFixed(2)} c/u</p>
                        </div>
                        <div className="flex items-center gap-3">
                          <div className="flex items-center gap-2">
                            <label className="text-xs font-bold text-slate-500 uppercase">Cant.</label>
                            <input 
                              type="number" 
                              step="0.01"
                              min="0.01"
                              value={item.cantidad}
                              onChange={(e) => {
                                const newReceta = [...receta]
                                newReceta[index].cantidad = parseFloat(e.target.value) || 0
                                setReceta(newReceta)
                              }}
                              className="w-20 rounded-lg border border-slate-200 px-2 py-1 text-sm font-bold text-slate-800 outline-none focus:border-primary"
                            />
                          </div>
                          <button 
                            type="button"
                            onClick={() => setReceta(receta.filter((_, i) => i !== index))}
                            className="p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                    <div className="flex justify-end pr-12 pt-2">
                      <p className="text-xs font-bold text-slate-500 uppercase">Costo Total Receta: <span className="text-sm text-slate-800 ml-1">${receta.reduce((acc, item) => acc + (Number(item.cantidad) * Number(item.precio_costo || 0)), 0).toFixed(2)}</span></p>
                    </div>
                  </div>
                )}

                <div className="flex items-center gap-2">
                  <select 
                    id="select-insumo"
                    className="flex-1 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 outline-none transition-colors focus:border-primary"
                    defaultValue=""
                  >
                    <option value="" disabled>Seleccionar insumo para agregar...</option>
                    {insumosDisponibles.map(p => (
                      <option key={p.id} value={p.id}>{p.nombre} (Stock: {p.stock_actual})</option>
                    ))}
                  </select>
                  <button 
                    type="button"
                    onClick={() => {
                      const select = document.getElementById('select-insumo') as HTMLSelectElement
                      if (!select.value) return
                      const insumoId = parseInt(select.value)
                      const insumo = insumosDisponibles.find(p => p.id === insumoId)
                      if (insumo && !receta.find(r => r.insumo_id === insumoId)) {
                        setReceta([...receta, { insumo_id: insumoId, cantidad: 1, insumo_nombre: insumo.nombre, precio_costo: insumo.precio_costo }])
                      }
                      select.value = ''
                    }}
                    className="bg-slate-100 hover:bg-slate-200 text-slate-700 px-4 py-2.5 rounded-xl font-bold flex items-center gap-2 transition-colors"
                  >
                    <Plus className="w-4 h-4" />
                    Agregar
                  </button>
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={isSubmitting}
                  className="rounded-xl px-5 py-2.5 text-sm font-bold text-slate-500 hover:bg-slate-50 hover:text-slate-800 transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-primary to-primary-dark px-6 py-2.5 text-sm font-black text-white shadow-lg shadow-primary/30 transition-all hover:shadow-primary/50 disabled:opacity-60"
                >
                  {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
                  {isEditing ? 'Guardar Cambios' : 'Crear Producto'}
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-6">
              {producto && <StockHistory productoId={producto.id} />}
            </div>
          )}
        </div>
      </div>

      <CostoImpresionModal
        isOpen={isCostoModalOpen}
        onClose={() => setIsCostoModalOpen(false)}
        initialHoras={watch('horas_impresion') || 0}
        initialGramos={watch('peso_gramos') || 0}
        initialPrecioVenta={watch('precio_venta') || 0}
        onApply={(costoCalculado, h, g, precioVentaCalculado) => {
          setValue('precio_costo', costoCalculado)
          setValue('horas_impresion', h)
          setValue('peso_gramos', g)
          if (precioVentaCalculado && precioVentaCalculado > 0) {
            setValue('precio_venta', precioVentaCalculado)
            toast(`Costo ($${costoCalculado}) y Venta ($${precioVentaCalculado}) aplicados`, 'success')
          } else {
            toast(`Precio de costo ($${costoCalculado}) aplicado`, 'success')
          }
        }}
      />
    </div>
  )
}
