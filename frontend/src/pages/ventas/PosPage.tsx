import { useState, useMemo, useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { useProductos } from '@/hooks/useProductos'
import { useClientes, useCreateCliente } from '@/hooks/useClientes'
import { useCreatePedido } from '@/hooks/usePedidos'
import { toast } from '@/store/toastStore'
import { formatARS } from '@/lib/cost-calculator'
import api from '@/lib/api'
import { ProductoFormModal } from '@/components/productos/ProductoFormModal'
import { MakerWorldImportModal } from '@/components/productos/MakerWorldImportModal'
import { PosCustomerPicker } from '@/components/pos/PosCustomerPicker'
import {
  Search,
  Plus,
  Minus,
  Trash2,
  UserPlus,
  Package,
  CheckCircle2,
  FileText,
  Loader2,
  RefreshCw,
  ShoppingBag,
  CreditCard,
  MessageSquare,
  Sparkles,
  ChevronLeft,
  Truck,
  Printer,
  ChevronDown,
  ExternalLink,
  Link2,
} from 'lucide-react'
import {
  calcularTarifaCorreoArgentino,
  PROVINCIAS_CORREO_ARG,
  type ShippingConfig,
} from '@/lib/correoArgentino'
import type { ApiResponse, Cliente, PedidoEstado } from '@/types'
import {
  calcularPrecioProductoCliente,
  calcularPrecioMayoristaDefault,
  esClienteMayorista,
} from '@/lib/pricing'

interface ContactMatch {
  id: number
  nombre: string
  email: boolean
  telefono: boolean
}

interface PostalRate {
  service: string
  price: number
  product_type: string
  days_min: number
  days_max: number
}

interface PostalQuote {
  key: string
  expires_at: number
  rates: PostalRate[]
}

export interface PosCartItem {
  producto_id: number
  nombre: string
  imagen_url?: string
  cantidad: number
  precio_unit: number
  costo_unitario?: number
  notas: string
  archivo_url?: string
  precio_base?: number
  selected_piezas?: Record<string, boolean>
}

export default function PosPage() {
  const navigate = useNavigate()
  const { data: productosData, isLoading: loadingProductos, refetch: refetchProds } = useProductos({ per_page: 500 })
  const { data: defaultClient } = useClientes({ per_page: 1, orden: 'pos_default' })
  const createPedido = useCreatePedido()
  const createCliente = useCreateCliente()

  // UI state
  const [search, setSearch] = useState('')
  const [selectedCategory, setSelectedCategory] = useState<string>('all')
  const [cart, setCart] = useState<PosCartItem[]>([])
  const [mobileView, setMobileView] = useState<'catalog' | 'ticket'>('catalog')

  // Order Details State
  const [selectedClient, setSelectedClient] = useState<Cliente>()
  const [descuentoPct, setDescuentoPct] = useState<number>(0)
  const [estadoPedido, setEstadoPedido] = useState<PedidoEstado>('aprobado')
  const [cobrarAhora, setCobrarAhora] = useState(false)
  const [medioCobro, setMedioCobro] = useState('efectivo')
  const intentoCobro = useRef<{ contenido: string; clave: string } | null>(null)
  const [notasGenerales, setNotasGenerales] = useState<string>('')

  // Shipping (Correo Argentino) State
  const [includeShipping, setIncludeShipping] = useState<boolean>(false)
  const [shippingQuote, setShippingQuote] = useState<PostalQuote | null>(null)
  const [shippingError, setShippingError] = useState<{ key: string; message: string } | null>(null)
  const [shippingLoading, setShippingLoading] = useState(false)
  const [shippingMode, setShippingMode] = useState<'live' | 'estimate' | 'error' | null>(null)
  const [rateIndex, setRateIndex] = useState(0)
  const [showShippingDetails, setShowShippingDetails] = useState<boolean>(false)
  const [shippingConfig, setShippingConfig] = useState<ShippingConfig>({
    destinatarioNombre: '',
    telefono: '',
    email: '',
    calle: '',
    altura: '',
    pisoDpto: '',
    localidad: '',
    provinciaCodigo: 'B',
    codigoPostal: '',
    deliveryType: 'homeDelivery',
    pesoGramos: 350,
    altoCm: 15,
    anchoCm: 20,
    largoCm: 25,
  })

  // Modals
  const [isProductoModalOpen, setIsProductoModalOpen] = useState(false)
  const [isMakerWorldModalOpen, setIsMakerWorldModalOpen] = useState(false)
  const [isNewClienteModalOpen, setIsNewClienteModalOpen] = useState(false)
  const [newClienteNombre, setNewClienteNombre] = useState('')
  const [newClienteTelefono, setNewClienteTelefono] = useState('')
  const [newClienteEmail, setNewClienteEmail] = useState('')
  const [newClienteDireccion, setNewClienteDireccion] = useState('')
  const [newClienteTipo, setNewClienteTipo] = useState<'minorista' | 'mayorista'>('minorista')
  const [duplicateWarning, setDuplicateWarning] = useState<{ key: string; matches: ContactMatch[] }>()
  const [loadingClientId, setLoadingClientId] = useState<number>()

  // Item Edit Note Modal
  const [itemNoteModalIndex, setItemNoteModalIndex] = useState<number | null>(null)
  const [tempNoteValue, setTempNoteValue] = useState<string>('')
  const [tempUrlValue, setTempUrlValue] = useState<string>('')

  // Quick Add Item Modal/State
  const [selectedProductForAdd, setSelectedProductForAdd] = useState<any | null>(null)
  const [quickQty, setQuickQty] = useState<number>(1)
  const [quickPrice, setQuickPrice] = useState<number>(0)
  const [quickCosto, setQuickCosto] = useState<number>(0)
  const [quickNota, setQuickNota] = useState<string>('')
  const [quickArchivoUrl, setQuickArchivoUrl] = useState<string>('')
  const [posSelectedPiezas, setPosSelectedPiezas] = useState<Record<string, boolean>>({})

  const currentSelectedClient = selectedClient ?? defaultClient?.data[0]
  const activeClienteId = currentSelectedClient?.id
  const recipientName = currentSelectedClient?.nombre ?? ''
  const recipientPhone = currentSelectedClient?.telefono ?? ''
  const recipientEmail = currentSelectedClient?.email ?? ''
  const recipientAddress = currentSelectedClient?.direccion ?? ''

  // Categories extraction
  const categories = useMemo(() => {
    if (!productosData?.data) return []
    const catMap = new Map<string, number>()
    productosData.data.forEach((p) => {
      const cat = p.categoria_nombre || 'General'
      catMap.set(cat, (catMap.get(cat) || 0) + 1)
    })
    return Array.from(catMap.entries()).map(([name, count]) => ({ name, count }))
  }, [productosData])

  // Filtered Products
  const filteredProducts = useMemo(() => {
    if (!productosData?.data) return []
    return productosData.data.filter((p) => {
      if (p.es_vendible === 0) return false
      if (selectedCategory !== 'all' && (p.categoria_nombre || 'General') !== selectedCategory) {
        return false
      }
      if (search.trim()) {
        const q = search.toLowerCase()
        return (
          p.nombre.toLowerCase().includes(q) ||
          (p.sku || '').toLowerCase().includes(q) ||
          (p.subcategoria || '').toLowerCase().includes(q)
        )
      }
      return true
    })
  }, [productosData, selectedCategory, search])

  const parsedModalPiezas = useMemo(() => {
    if (!selectedProductForAdd) return []
    if (Array.isArray(selectedProductForAdd.piezas)) return selectedProductForAdd.piezas
    if (typeof selectedProductForAdd.piezas === 'string' && selectedProductForAdd.piezas.trim()) {
      try {
        const parsed = JSON.parse(selectedProductForAdd.piezas)
        if (Array.isArray(parsed)) return parsed
      } catch (e) {}
    }
    return []
  }, [selectedProductForAdd])

  // Open Quick Add Modal
  const handleOpenQuickAdd = (p: any) => {
    setSelectedProductForAdd(p)
    setQuickQty(1)
    setQuickNota('')
    setQuickArchivoUrl(p.archivo_url || '')

    let parsedPiezas: any[] = []
    if (Array.isArray(p.piezas)) {
      parsedPiezas = p.piezas
    } else if (typeof p.piezas === 'string' && p.piezas.trim()) {
      try {
        const parsed = JSON.parse(p.piezas)
        if (Array.isArray(parsed)) parsedPiezas = parsed
      } catch (e) {}
    }

    let baseListPrice = Number(p.precio_venta) || 0
    let baseCosto = Number(p.precio_costo) || 0
    const initialMap: Record<string, boolean> = {}

    if (parsedPiezas.length > 0) {
      let sumPieces = 0
      parsedPiezas.forEach((pi: any) => {
        initialMap[pi.id || pi.nombre] = true
        sumPieces += Number(pi.precio) || 0
      })
      baseListPrice = sumPieces > 0 ? sumPieces : (Number(p.precio_venta) || 0)
      baseCosto = parsedPiezas.reduce((acc: number, pi: any) => acc + (Number(pi.precio_costo) || 0), 0) || Number(p.precio_costo) || 0
      setPosSelectedPiezas(initialMap)
    } else {
      setPosSelectedPiezas({})
    }

    const effectivePrice = calcularPrecioProductoCliente({
      producto: p,
      cliente: currentSelectedClient,
      cantidad: 1,
      precioBaseInicial: baseListPrice,
      todasLasPiezasSeleccionadas: true,
    })

    setQuickPrice(effectivePrice)
    setQuickCosto(baseCosto)
  }

  // Recalcular precio de piezas y volumen dinámicamente en el modal rápido
  const updateModalPriceForPiezas = (newMap: Record<string, boolean>, qtyOverride?: number) => {
    if (!selectedProductForAdd) return
    let sumPieces = 0
    let sumCosto = 0
    let selectedCount = 0

    if (parsedModalPiezas.length > 0) {
      parsedModalPiezas.forEach((pi: any) => {
        if (newMap[pi.id || pi.nombre]) {
          selectedCount++
          sumPieces += Number(pi.precio) || 0
          sumCosto += Number(pi.precio_costo) || 0
        }
      })
    } else {
      sumPieces = Number(selectedProductForAdd.precio_venta) || 0
      sumCosto = Number(selectedProductForAdd.precio_costo) || 0
    }

    const currentQty = qtyOverride !== undefined ? qtyOverride : quickQty
    const allSelected = parsedModalPiezas.length === 0 || (selectedCount === parsedModalPiezas.length && selectedCount > 0)
    const effective = calcularPrecioProductoCliente({
      producto: selectedProductForAdd,
      cliente: currentSelectedClient,
      cantidad: currentQty,
      precioBaseInicial: sumPieces,
      todasLasPiezasSeleccionadas: allSelected,
    })

    setQuickPrice(effective)
    setQuickCosto(sumCosto || Number(selectedProductForAdd.precio_costo) || 0)
  }

  // Confirm Quick Add to Cart
  const handleConfirmAddToCart = () => {
    if (!selectedProductForAdd) return

    let itemNombre = selectedProductForAdd.nombre
    if (parsedModalPiezas.length > 0) {
      const selectedList = parsedModalPiezas.filter((p: any) => posSelectedPiezas[p.id || p.nombre])
      if (selectedList.length === 0) {
        toast('Seleccioná al menos 1 pieza para agregar a la venta', 'error')
        return
      }
      const names = selectedList.map((p: any) => p.nombre).join(', ')
      itemNombre = `${selectedProductForAdd.nombre} (${selectedList.length} pieza${selectedList.length > 1 ? 's' : ''}: ${names})`
    }

    let baseListPrice = Number(selectedProductForAdd.precio_venta) || 0
    if (parsedModalPiezas.length > 0) {
      const sumPieces = parsedModalPiezas.reduce((sum: number, p: any) => {
        return sum + (posSelectedPiezas[p.id || p.nombre] ? (Number(p.precio) || 0) : 0)
      }, 0)
      if (sumPieces > 0) baseListPrice = sumPieces
    }

    const existingIndex = cart.findIndex(
      (item) =>
        item.producto_id === selectedProductForAdd.id &&
        item.nombre === itemNombre &&
        item.notas === quickNota &&
        (item.archivo_url || '') === (quickArchivoUrl.trim() || '')
    )

    if (existingIndex >= 0) {
      const updated = [...cart]
      const totalQty = updated[existingIndex].cantidad + quickQty
      const allSelected =
        !updated[existingIndex].selected_piezas ||
        Object.keys(updated[existingIndex].selected_piezas || {}).length === 0 ||
        (Array.isArray((selectedProductForAdd as any).piezas) &&
          (selectedProductForAdd as any).piezas.every((pi: any) => updated[existingIndex].selected_piezas?.[pi.id || pi.nombre]))

      const recalculatedPrice = calcularPrecioProductoCliente({
        producto: selectedProductForAdd,
        cliente: currentSelectedClient,
        cantidad: totalQty,
        precioBaseInicial: updated[existingIndex].precio_base || baseListPrice,
        todasLasPiezasSeleccionadas: allSelected,
      })

      updated[existingIndex].cantidad = totalQty
      updated[existingIndex].precio_unit = recalculatedPrice
      updated[existingIndex].costo_unitario = quickCosto
      updated[existingIndex].precio_base = baseListPrice
      setCart(updated)
    } else {
      setCart((prev) => [
        ...prev,
        {
          producto_id: selectedProductForAdd.id,
          nombre: itemNombre,
          imagen_url: selectedProductForAdd.imagen_url,
          cantidad: quickQty,
          precio_unit: quickPrice,
          costo_unitario: quickCosto,
          notas: quickNota,
          archivo_url: quickArchivoUrl.trim() || undefined,
          precio_base: baseListPrice,
          selected_piezas: { ...posSelectedPiezas },
        },
      ])
    }

    setSelectedProductForAdd(null)
    toast(`"${itemNombre}" agregado a la venta`, 'success')
  }

  // Cambio de cliente con recálculo dinámico en el carrito
  const handleClientChange = (newClient: Cliente) => {
    if (newClient.id === activeClienteId) return
    setSelectedClient(newClient)
    if (cart.length === 0) return

    let updatedCount = 0
    const updatedCart = cart.map((item) => {
      const prod = productosData?.data?.find((p) => p.id === item.producto_id)
      if (!prod) return item

      const baseList = item.precio_base || Number(prod.precio_venta) || item.precio_unit
      const allSelected =
        !item.selected_piezas ||
        Object.keys(item.selected_piezas).length === 0 ||
        (Array.isArray((prod as any).piezas) &&
          (prod as any).piezas.every((pi: any) => item.selected_piezas?.[pi.id || pi.nombre]))

      const recalculated = calcularPrecioProductoCliente({
        producto: prod,
        cliente: newClient,
        cantidad: item.cantidad,
        precioBaseInicial: baseList,
        todasLasPiezasSeleccionadas: allSelected,
      })

      if (recalculated !== item.precio_unit) {
        updatedCount++
        return {
          ...item,
          precio_unit: recalculated,
        }
      }
      return item
    })

    if (updatedCount > 0) {
      setCart(updatedCart)
      toast(
        `Precios del carrito recalculados para ${newClient.nombre} (${newClient.tipo_cliente === 'mayorista' ? 'Tarifa Mayorista / -20%' : 'Tarifa Minorista'})`,
        'info'
      )
    }
  }

  // Cart operations
  const updateCartQty = (index: number, newQty: number) => {
    if (newQty <= 0) {
      setCart((prev) => prev.filter((_, i) => i !== index))
      return
    }
    setCart((prev) =>
      prev.map((item, i) => {
        if (i !== index) return item
        const prod = productosData?.data?.find((p) => p.id === item.producto_id)
        if (!prod) return { ...item, cantidad: newQty }

        const baseList = item.precio_base || Number(prod.precio_venta) || item.precio_unit
        const allSelected =
          !item.selected_piezas ||
          Object.keys(item.selected_piezas).length === 0 ||
          (Array.isArray((prod as any).piezas) &&
            (prod as any).piezas.every((pi: any) => item.selected_piezas?.[pi.id || pi.nombre]))

        const recalculated = calcularPrecioProductoCliente({
          producto: prod,
          cliente: currentSelectedClient,
          cantidad: newQty,
          precioBaseInicial: baseList,
          todasLasPiezasSeleccionadas: allSelected,
        })

        return {
          ...item,
          cantidad: newQty,
          precio_unit: recalculated,
        }
      })
    )
  }

  const removeCartItem = (index: number) => {
    setCart((prev) => prev.filter((_, i) => i !== index))
  }

  const openNoteEdit = (index: number) => {
    setItemNoteModalIndex(index)
    setTempNoteValue(cart[index]?.notas || '')
    setTempUrlValue(cart[index]?.archivo_url || '')
  }

  const saveNoteEdit = () => {
    if (itemNoteModalIndex !== null) {
      setCart((prev) =>
        prev.map((item, i) =>
          i === itemNoteModalIndex
            ? { ...item, notas: tempNoteValue, archivo_url: tempUrlValue.trim() || undefined }
            : item
        )
      )
      setItemNoteModalIndex(null)
    }
  }

  // Sync client details into shippingConfig
  useEffect(() => {
    setShippingQuote(null)
    setShippingError(null)
    setShippingConfig(prev => ({
      ...prev,
      destinatarioNombre: recipientName,
      telefono: recipientPhone,
      email: recipientEmail,
      calle: recipientAddress,
      altura: '',
      pisoDpto: '',
      localidad: '',
      provinciaCodigo: 'B',
      codigoPostal: '',
    }))
  }, [activeClienteId, recipientName, recipientPhone, recipientEmail, recipientAddress])

  // Estimated weight from cart products
  const totalCartWeightGrams = useMemo(() => {
    return cart.reduce((acc, item) => {
      const prod = productosData?.data.find((p) => p.id === item.producto_id)
      const weight = (prod as any)?.peso_gramos || 150
      return acc + weight * item.cantidad
    }, 0)
  }, [cart, productosData])

  useEffect(() => {
    if (totalCartWeightGrams > 0) {
      setShippingConfig((prev) => ({ ...prev, pesoGramos: totalCartWeightGrams }))
    }
  }, [totalCartWeightGrams])

  const parcel = {
    postal_code: shippingConfig.codigoPostal.trim(),
    delivery: shippingConfig.deliveryType === 'homeDelivery' ? 'D' : 'S',
    weight: Math.ceil(shippingConfig.pesoGramos),
    height: shippingConfig.altoCm,
    width: shippingConfig.anchoCm,
    length: shippingConfig.largoCm,
  }
  const parcelKey = JSON.stringify(parcel)
  const currentQuote = shippingQuote?.key === parcelKey ? shippingQuote : null
  const selectedRate = currentQuote && currentQuote.expires_at > Date.now() / 1000
    ? currentQuote.rates[rateIndex]
    : undefined
  const estimate = includeShipping && shippingMode === 'estimate'
    ? calcularTarifaCorreoArgentino(shippingConfig)
    : null
  const shippingPrice = includeShipping ? selectedRate?.price ?? estimate?.precioFinal ?? 0 : 0

  useEffect(() => {
    if (!includeShipping) return
    const controller = new AbortController()
    api.get('/envios/mi-correo/estado', { signal: controller.signal })
      .then(({ data }) => setShippingMode(data.data.configured ? 'live' : 'estimate'))
      .catch(() => {
        if (!controller.signal.aborted) setShippingMode('error')
      })
    return () => controller.abort()
  }, [includeShipping])

  async function quoteShipping() {
    setShippingLoading(true)
    setShippingQuote(null)
    setShippingError(null)
    try {
      const { data } = await api.post('/envios/mi-correo/cotizar', parcel)
      setShippingQuote({ ...data.data, key: parcelKey })
      setRateIndex(0)
    } catch (error: unknown) {
      const requestError = error as { response?: { data?: { message?: string } } }
      setShippingError({ key: parcelKey, message: requestError.response?.data?.message || 'No se pudo cotizar el envío.' })
    } finally {
      setShippingLoading(false)
    }
  }

  // Calculations
  const subtotal = useMemo(() => {
    return cart.reduce((sum, item) => sum + item.cantidad * item.precio_unit, 0)
  }, [cart])

  const total = useMemo(() => {
    const factor = 1 - descuentoPct / 100
    const renglones = cart.map(item => item.cantidad * item.precio_unit)
    if (shippingPrice > 0) renglones.push(shippingPrice)
    return renglones.reduce((sum, bruto) => sum + Math.round(Math.round((bruto + Number.EPSILON) * 100) * factor + 1e-8), 0) / 100
  }, [cart, descuentoPct, shippingPrice])

  // Submit POS Sale
  const handleCheckout = async () => {
    if (cart.length === 0) {
      toast('El carrito está vacío', 'error')
      return
    }
    if (!activeClienteId) {
      toast('Seleccioná un cliente para continuar', 'error')
      return
    }
    if (includeShipping && shippingMode === 'estimate' && !parcel.postal_code) {
      toast('Ingresá el código postal de destino.', 'error')
      return
    }
    if (includeShipping && shippingMode !== 'estimate' && (!selectedRate || !currentQuote || currentQuote.expires_at <= Date.now() / 1000)) {
      toast('Cotizá el envío con Correo Argentino antes de registrar la venta.', 'error')
      return
    }

    if (cobrarAhora && (!['aprobado', 'en_produccion', 'terminado', 'entregado'].includes(estadoPedido) || total <= 0)) {
      toast('Elegí un estado de pedido activo y un total mayor que cero para cobrar.', 'error')
      return
    }

    try {
      const itemsPayload: Array<{
        producto_id?: number | null
        descripcion?: string
        selected_piece_ids?: string[]
        cantidad: number
        precio_unit: number
        costo_unitario?: number
        subtotal: number
        notas?: string
        archivo_url?: string
      }> = cart.map((item) => ({
        producto_id: item.producto_id,
        ...(item.selected_piezas && Object.values(item.selected_piezas).some(Boolean) ? {
          selected_piece_ids: Object.keys(item.selected_piezas).filter(key => item.selected_piezas?.[key]),
          descripcion: item.nombre.slice(0, 300),
        } : {}),
        cantidad: item.cantidad,
        precio_unit: item.precio_unit,
        costo_unitario: item.costo_unitario,
        subtotal: item.cantidad * item.precio_unit,
        notas: item.notas,
        archivo_url: item.archivo_url,
      }))

      if (includeShipping && shippingPrice > 0) {
        const shippingService = selectedRate?.service || 'Correo Argentino (estimado)'
        itemsPayload.push({
          producto_id: null,
          descripcion: `${shippingService} - ${shippingConfig.deliveryType === 'homeDelivery' ? 'Domicilio' : 'Sucursal'} (CP ${shippingConfig.codigoPostal})`,
          cantidad: 1,
          precio_unit: shippingPrice,
          subtotal: shippingPrice,
          notas: `Correo Arg. ${shippingConfig.deliveryType === 'homeDelivery' ? 'Domicilio' : 'Sucursal'} (CP ${shippingConfig.codigoPostal})`,
        })
      }



      const shippingNote = includeShipping
        ? ` | ENVÍO CORREO ARGENTINO [CP: ${shippingConfig.codigoPostal} | ${shippingConfig.localidad} (${shippingConfig.provinciaCodigo}) | Medidas: ${shippingConfig.altoCm}x${shippingConfig.anchoCm}x${shippingConfig.largoCm}cm - ${shippingConfig.pesoGramos}g | Entrega: ${shippingConfig.deliveryType}]`
        : ''

      const payload = {
        cliente_id: Number(activeClienteId),
        estado: estadoPedido,
        origen: 'pos' as const,
        descuento_pct: descuentoPct,
        impuesto_pct: 0,
        notas: (notasGenerales.trim() || 'Venta efectuada en Terminal POS') + shippingNote,
        items: itemsPayload,
      }

      const importe = Math.round(total * 100)
      const contenido = JSON.stringify([payload, importe, medioCobro])
      if (cobrarAhora && intentoCobro.current?.contenido !== contenido) {
        intentoCobro.current = { contenido, clave: crypto.randomUUID() }
      }
      const created = await createPedido.mutateAsync({
        ...payload,
        ...(cobrarAhora && intentoCobro.current ? {
          cobro_pos: { clave: intentoCobro.current.clave, importe, medio: medioCobro },
        } : {}),
      })
      intentoCobro.current = null
      setCart([])
      setCobrarAhora(false)
      toast(cobrarAhora ? 'Venta y cobro registrados' : 'Venta registrada en Pedidos', 'success')

      if (includeShipping && created?.id) {
        try {
          await api.post('/pedidos/' + created.id + '/envio', { data: {
            name: shippingConfig.destinatarioNombre,
            phone: shippingConfig.telefono,
            email: shippingConfig.email,
            street: shippingConfig.calle,
            number: shippingConfig.altura,
            reference: shippingConfig.pisoDpto,
            city: shippingConfig.localidad,
            province: shippingConfig.provinciaCodigo,
            postal_code: shippingConfig.codigoPostal.trim(),
            delivery: parcel.delivery,
            product_type: selectedRate?.product_type === 'EP' ? 'EP' : 'CP',
            weight: parcel.weight,
            height: parcel.height,
            width: parcel.width,
            length: parcel.length,
          } })
        } catch {
          toast('La venta se guardó. Completá o revisá los datos del envío en el pedido.', 'info')
        }
        navigate('/pedidos/' + created.id + '#envio')
      }

      setNotasGenerales('')
      setDescuentoPct(0)
      setIncludeShipping(false)
      setShippingQuote(null)
      setEstadoPedido('aprobado')
    } catch (e: any) {
      toast(e?.response?.data?.message || 'Error al procesar la venta', 'error')
    }
  }


  const newClientData = {
    nombre: newClienteNombre.trim(),
    telefono: newClienteTelefono.trim() || undefined,
    email: newClienteEmail.trim() || undefined,
    direccion: newClienteDireccion.trim() || undefined,
    tipo_cliente: newClienteTipo,
  }
  const newClientKey = JSON.stringify(newClientData)
  const contactMatches = duplicateWarning?.key === newClientKey ? duplicateWarning.matches : []
  const savingClient = createCliente.isPending || loadingClientId !== undefined

  function closeQuickClient() {
    setIsNewClienteModalOpen(false)
    setDuplicateWarning(undefined)
  }

  function finishQuickClient(client: Cliente) {
    closeQuickClient()
    setNewClienteNombre('')
    setNewClienteTelefono('')
    setNewClienteEmail('')
    setNewClienteDireccion('')
    setNewClienteTipo('minorista')
    handleClientChange(client)
  }

  async function createQuickClient(confirmMatches = false) {
    if (!newClientData.nombre || savingClient || (!confirmMatches && contactMatches.length)) return
    try {
      const client = await createCliente.mutateAsync({
        ...newClientData,
        verificar_duplicados: true,
        confirmar_coincidencias: confirmMatches ? contactMatches.map(match => match.id) : [],
      })
      toast('Cliente creado exitosamente', 'success')
      finishQuickClient(client)
    } catch (caught: unknown) {
      const error = caught as { response?: { status: number; data?: { errors?: { coincidencias?: ContactMatch[] } } } }
      const matches = error.response?.data?.errors?.coincidencias
      if (error.response?.status === 409 && matches?.length) {
        setDuplicateWarning({ key: newClientKey, matches })
      } else {
        toast('Error al crear cliente', 'error')
      }
    }
  }

  async function selectExistingClient(id: number) {
    if (savingClient) return
    setLoadingClientId(id)
    try {
      const { data } = await api.get<ApiResponse<Cliente>>('/clientes/' + id)
      finishQuickClient(data.data)
    } catch {
      toast('No se pudo cargar el cliente existente', 'error')
    } finally {
      setLoadingClientId(undefined)
    }
  }

  return (
    <div className="min-h-[calc(100vh-5rem)] md:h-[calc(100vh-5rem)] flex flex-col md:flex-row gap-3 sm:gap-4 p-2 sm:p-4 bg-slate-50/50 pb-20 md:pb-4">
      {/* Mobile Top View Switcher */}
      <div className="md:hidden flex items-center bg-white p-1 rounded-2xl border border-slate-200 shadow-2xs">
        <button
          type="button"
          onClick={() => setMobileView('catalog')}
          className={`flex-1 py-2.5 text-xs font-black rounded-xl transition flex items-center justify-center gap-1.5 ${
            mobileView === 'catalog'
              ? 'bg-teal-600 text-white shadow-2xs'
              : 'text-slate-500 hover:text-slate-900'
          }`}
        >
          <Package className="h-4 w-4" />
          <span>Catálogo</span>
        </button>
        <button
          type="button"
          onClick={() => setMobileView('ticket')}
          className={`flex-1 py-2.5 text-xs font-black rounded-xl transition flex items-center justify-center gap-1.5 ${
            mobileView === 'ticket'
              ? 'bg-slate-900 text-white shadow-2xs'
              : 'text-slate-500 hover:text-slate-900'
          }`}
        >
          <FileText className="h-4 w-4" />
          <span>Ticket ({cart.length})</span>
          {cart.length > 0 && (
            <span className="ml-1 bg-teal-500 text-white text-[10px] px-1.5 py-0.5 rounded-full font-bold">
              {formatARS(total)}
            </span>
          )}
        </button>
      </div>

      {/* LEFT COLUMN: Catalog & Products */}
      <div
        className={`flex-1 flex-col min-w-0 bg-white rounded-3xl border border-slate-200 shadow-xs overflow-hidden ${
          mobileView === 'ticket' ? 'hidden md:flex' : 'flex'
        }`}
      >
        {/* Top Header / Controls */}
        <div className="p-4 border-b border-slate-100 space-y-3 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <div className="h-9 w-9 rounded-2xl bg-teal-500/10 text-teal-600 flex items-center justify-center font-black">
                <ShoppingBag className="h-5 w-5" />
              </div>
              <h1 className="text-lg font-black text-slate-900">Venta POS / Facturar</h1>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setIsProductoModalOpen(true)}
                className="flex items-center gap-1.5 px-3 py-2 bg-teal-50 text-teal-700 hover:bg-teal-100 rounded-xl text-xs font-bold transition"
              >
                <Plus className="h-4 w-4" />
                <span>Nuevo Producto</span>
              </button>

              <button
                type="button"
                onClick={() => setIsMakerWorldModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-teal-200 px-3 py-2 text-xs font-bold text-teal-700 transition-colors hover:bg-teal-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600"
              >
                <Sparkles aria-hidden="true" className="size-4" />
                Importar de MakerWorld
              </button>

              <button
                onClick={() => refetchProds()}
                className="p-2 text-slate-400 hover:text-slate-600 rounded-xl hover:bg-slate-50"
                title="Actualizar catálogo"
              >
                <RefreshCw className={`h-4 w-4 ${loadingProductos ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          {/* Search & Categories */}
          <div className="flex flex-col sm:flex-row items-center gap-3">
            <div className="relative flex-1 w-full">
              <Search className="h-4 w-4 absolute left-3.5 top-3 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por nombre o SKU..."
                className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-2xl text-xs font-medium focus:ring-2 focus:ring-teal-500 focus:bg-white focus:outline-none transition"
              />
            </div>

            {/* Category dropdown */}
            <div className="w-full sm:w-60 shrink-0">
              <select
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-2xl text-xs font-bold text-slate-700 focus:ring-2 focus:ring-teal-500 focus:bg-white focus:outline-none transition cursor-pointer"
              >
                <option value="all">Todas las Categorías ({productosData?.data?.length || 0})</option>
                {categories.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name} ({c.count})
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Product Grid */}
        <div className="flex-1 overflow-y-auto p-4">
          {loadingProductos ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
              {[...Array(8)].map((_, i) => (
                <div key={i} className="h-44 bg-slate-100 rounded-2xl animate-pulse" />
              ))}
            </div>
          ) : filteredProducts.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-64 text-slate-400">
              <Package className="h-12 w-12 mb-2 stroke-1" />
              <p className="font-bold text-sm">No se encontraron productos</p>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
              {filteredProducts.map((p) => (
                <div
                  key={p.id}
                  onClick={() => handleOpenQuickAdd(p)}
                  className="group bg-white border border-slate-200 hover:border-teal-500 rounded-2xl p-3 flex flex-col justify-between cursor-pointer transition shadow-2xs hover:shadow-md"
                >
                  <div>
                    <div className="relative aspect-square w-full rounded-xl bg-slate-50 overflow-hidden mb-2 border border-slate-100 flex items-center justify-center">
                      {p.imagen_url ? (
                        <img
                          src={p.imagen_url}
                          alt={p.nombre}
                          className="h-full w-full object-cover group-hover:scale-105 transition duration-200"
                        />
                      ) : (
                        <Package className="h-8 w-8 text-slate-300" />
                      )}
                      {p.sku && (
                        <span className="absolute top-1.5 left-1.5 bg-slate-900/70 text-white text-[9px] font-bold px-1.5 py-0.5 rounded-md backdrop-blur-xs">
                          {p.sku}
                        </span>
                      )}
                    </div>
                    <p className="font-bold text-slate-900 text-xs line-clamp-2 leading-tight">
                      {p.nombre}
                    </p>
                    <p className="text-[10px] text-teal-700 font-semibold mt-0.5">
                      {p.subcategoria || p.categoria_nombre || 'General'}
                    </p>
                  </div>

                  <div className="mt-3 flex items-center justify-between pt-2 border-t border-slate-100">
                    <div>
                      {currentSelectedClient?.tipo_cliente === 'mayorista' ? (
                        <div className="flex flex-col">
                          <span className="text-sm font-black text-amber-600">
                            ${calcularPrecioProductoCliente({ producto: p, cliente: currentSelectedClient }).toLocaleString('es-AR')}
                          </span>
                          <span className="text-[10px] text-slate-400 line-through">
                            ${p.precio_venta?.toLocaleString('es-AR')}
                          </span>
                        </div>
                      ) : (
                        <span className="text-sm font-black text-slate-900">
                          ${p.precio_venta?.toLocaleString('es-AR')}
                        </span>
                      )}
                    </div>
                    <button className="h-7 w-7 rounded-xl bg-teal-50 text-teal-600 group-hover:bg-teal-600 group-hover:text-white flex items-center justify-center transition">
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* RIGHT COLUMN: POS Ticket / Venta */}
      <div
        className={`w-full md:w-96 flex-col bg-white rounded-3xl border border-slate-200 shadow-xs overflow-hidden ${
          mobileView === 'catalog' ? 'hidden md:flex' : 'flex'
        }`}
      >
        {/* Ticket Header */}
        <div className="p-4 border-b border-slate-100 bg-slate-900 text-white space-y-3">
          {/* Mobile Back to Catalog Button */}
          <button
            type="button"
            onClick={() => setMobileView('catalog')}
            className="md:hidden flex items-center gap-1.5 text-xs text-teal-300 hover:text-white font-bold pb-1"
          >
            <ChevronLeft className="h-4 w-4" />
            <span>Volver al Catálogo de Productos</span>
          </button>

          <div className="flex items-center justify-between">
            <h2 className="text-sm font-black tracking-wide uppercase flex items-center gap-2 text-teal-400">
              <FileText className="h-4 w-4" /> Ticket de Venta
            </h2>
            <span className="text-[10px] font-bold bg-teal-500/20 text-teal-300 px-2 py-0.5 rounded-full border border-teal-500/30">
              N° Nuevo
            </span>
          </div>

          {/* Client Selection */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-bold text-slate-300">Cliente</label>
              {currentSelectedClient && (
                <span className={`text-[10px] font-black px-2 py-0.5 rounded-md uppercase tracking-wider ${
                  currentSelectedClient.tipo_cliente === 'mayorista'
                    ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                    : 'bg-slate-700 text-slate-300'
                }`}>
                  {currentSelectedClient.tipo_cliente === 'mayorista' ? '⭐ Mayorista (-20%)' : 'Minorista'}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <PosCustomerPicker selected={currentSelectedClient} onSelect={handleClientChange} />
              <button
                onClick={() => setIsNewClienteModalOpen(true)}
                className="p-2 bg-slate-800 hover:bg-slate-700 text-teal-400 rounded-xl border border-slate-700 transition"
                title="Nuevo cliente"
              >
                <UserPlus className="h-4 w-4" />
              </button>
            </div>
            {currentSelectedClient?.tipo_cliente === 'mayorista' && (
              <div className="flex items-center gap-1.5 px-2.5 py-1 bg-amber-500/10 border border-amber-500/30 rounded-lg text-[10px] font-bold text-amber-300">
                <Sparkles className="h-3 w-3 text-amber-400 shrink-0" />
                <span>Tarifa Mayorista activa (-20% o precio mayorista de catálogo)</span>
              </div>
            )}
          </div>
        </div>

        {/* Selected Items Ticket List & Footer (Scrollable container) */}
        <div className="flex-1 overflow-y-auto min-h-0 flex flex-col">
          <div className="p-4 space-y-2 divide-y divide-slate-100 flex-1">
          {cart.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-48 text-slate-400">
              <ShoppingBag className="h-10 w-10 mb-2 stroke-1 text-slate-300" />
              <p className="text-xs font-bold">Carrito vacío</p>
              <p className="text-[11px] text-slate-400 text-center mt-1">
                Haz clic en un producto para agregarlo
              </p>
            </div>
          ) : (
            cart.map((item, index) => (
              <div key={index} className="pt-2 first:pt-0">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-extrabold text-slate-900 leading-tight">
                      {item.nombre}
                    </p>
                    <p className="text-[11px] text-slate-500 font-medium">
                      ${item.precio_unit.toLocaleString('es-AR')} x {item.cantidad} ={' '}
                      <strong className="text-slate-900">
                        ${(item.cantidad * item.precio_unit).toLocaleString('es-AR')}
                      </strong>
                    </p>

                    {/* Nota Breve & Archivo STL Badges */}
                    <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                      <button
                        onClick={() => openNoteEdit(index)}
                        className={`flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-lg border transition ${
                          item.notas
                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                            : 'bg-slate-50 text-slate-400 hover:text-slate-600 border-dashed border-slate-200'
                        }`}
                      >
                        <MessageSquare className="h-3 w-3 shrink-0" />
                        <span className="truncate max-w-[130px]">{item.notas ? `Nota: ${item.notas}` : '+ Agregar Nota'}</span>
                      </button>

                      {item.archivo_url && (
                        <a
                          href={item.archivo_url}
                          target="_blank"
                          rel="noreferrer"
                          className="flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-lg border bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100 transition truncate max-w-[130px]"
                          title={item.archivo_url}
                        >
                          <ExternalLink className="h-3 w-3 shrink-0" />
                          <span className="truncate">STL / Archivo</span>
                        </a>
                      )}
                    </div>
                  </div>

                  {/* Quantity buttons */}
                  <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl">
                    <button
                      onClick={() => updateCartQty(index, item.cantidad - 1)}
                      className="h-5 w-5 bg-white rounded-lg flex items-center justify-center text-slate-600 hover:bg-slate-200 font-bold"
                    >
                      <Minus className="h-3 w-3" />
                    </button>
                    <span className="text-xs font-black text-slate-800 w-5 text-center">
                      {item.cantidad}
                    </span>
                    <button
                      onClick={() => updateCartQty(index, item.cantidad + 1)}
                      className="h-5 w-5 bg-white rounded-lg flex items-center justify-center text-slate-600 hover:bg-slate-200 font-bold"
                    >
                      <Plus className="h-3 w-3" />
                    </button>

                    <button
                      onClick={() => removeCartItem(index)}
                      className="h-5 w-5 text-red-400 hover:text-red-600 ml-1"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
          </div>

          {/* Footer Summary & Payment */}
          <div className="p-4 border-t border-slate-200 bg-slate-50/80 space-y-3 shrink-0">
          {/* Options: Discount & Status */}
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div>
              <label className="font-bold text-slate-600 block mb-1">Descuento (%)</label>
              <input
                type="number"
                min="0"
                max="100"
                value={descuentoPct}
                onChange={(e) => setDescuentoPct(parseFloat(e.target.value) || 0)}
                className="w-full p-2 bg-white border border-slate-200 rounded-xl font-bold text-slate-900"
              />
            </div>
            <div>
              <label className="font-bold text-slate-600 block mb-1">Estado Venta</label>
              <select
                value={estadoPedido}
                onChange={(e) => setEstadoPedido(e.target.value as PedidoEstado)}
                className="w-full p-2 bg-white border border-slate-200 rounded-xl font-bold text-slate-900"
              >
                <option value="presupuesto">Presupuesto</option>
                <option value="aprobado">Pedido</option>
                <option value="en_produccion">En proceso</option>
                <option value="terminado">Terminado</option>
                <option value="entregado">Entregado</option>
                <option value="anulado">Anulado</option>
              </select>
            </div>
          </div>

          {/* Envío Correo Argentino Card */}
          <div className="rounded-2xl border border-slate-200 bg-white p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeShipping}
                  onChange={(e) => {
                    setIncludeShipping(e.target.checked)
                    if (e.target.checked) {
                      setShippingMode(null)
                      setShippingQuote(null)
                      setShowShippingDetails(true)
                    }
                  }}
                  className="h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                />
                <div className="flex items-center gap-1.5 font-extrabold text-xs text-slate-800">
                  <Truck className="h-4 w-4 text-amber-500" />
                  <span>Envío Correo Argentino</span>
                </div>
              </label>

              {includeShipping && (
                <button
                  type="button"
                  onClick={() => setShowShippingDetails(!showShippingDetails)}
                  className="text-[11px] font-bold text-teal-600 hover:text-teal-700 flex items-center gap-0.5"
                >
                  <span>{showShippingDetails ? 'Menos' : 'Detalles'}</span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 transition-transform ${
                      showShippingDetails ? 'rotate-180' : ''
                    }`}
                  />
                </button>
              )}
            </div>

            {includeShipping && (
              <div className="space-y-2.5 pt-1 text-xs">
                {/* CP & Province */}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="font-bold text-slate-600 block mb-0.5 text-[11px]">
                      Código Postal (CP)
                    </label>
                    <input
                      type="text"
                      maxLength={8}
                      value={shippingConfig.codigoPostal}
                      onChange={(e) =>
                        setShippingConfig({ ...shippingConfig, codigoPostal: e.target.value })
                      }
                      placeholder="Ej: 1425"
                      className="w-full p-2 bg-slate-50 border border-slate-200 rounded-xl font-black text-slate-900 focus:bg-white"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-slate-600 block mb-0.5 text-[11px]">
                      Provincia Destino
                    </label>
                    <select
                      value={shippingConfig.provinciaCodigo}
                      onChange={(e) =>
                        setShippingConfig({ ...shippingConfig, provinciaCodigo: e.target.value })
                      }
                      className="w-full p-2 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-900 text-[11px] focus:bg-white"
                    >
                      {PROVINCIAS_CORREO_ARG.map((p) => (
                        <option key={p.codigo} value={p.codigo}>
                          {p.nombre} ({p.codigo})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Tipo de Entrega */}
                <div className="grid grid-cols-2 gap-1.5 bg-slate-100 p-1 rounded-xl text-[11px] font-bold">
                  <button
                    type="button"
                    onClick={() =>
                      setShippingConfig({ ...shippingConfig, deliveryType: 'homeDelivery' })
                    }
                    className={`py-1.5 rounded-lg transition ${
                      shippingConfig.deliveryType === 'homeDelivery'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-500'
                    }`}
                  >
                    🏠 Domicilio
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setShippingConfig({ ...shippingConfig, deliveryType: 'agency' })
                    }
                    className={`py-1.5 rounded-lg transition ${
                      shippingConfig.deliveryType === 'agency'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-500'
                    }`}
                  >
                    🏬 Sucursal
                  </button>
                </div>

                {/* Collapsible Destination & Package details */}
                {showShippingDetails && (
                  <div className="space-y-2 pt-2 border-t border-slate-100 bg-slate-50/60 p-2 rounded-xl">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="font-bold text-slate-600 block mb-0.5 text-[10px]">
                          Localidad / Ciudad
                        </label>
                        <input
                          type="text"
                          value={shippingConfig.localidad}
                          onChange={(e) =>
                            setShippingConfig({ ...shippingConfig, localidad: e.target.value })
                          }
                          placeholder="Localidad"
                          className="w-full p-1.5 bg-white border border-slate-200 rounded-lg text-xs"
                        />
                      </div>
                      <div>
                        <label className="font-bold text-slate-600 block mb-0.5 text-[10px]">
                          Calle y Altura
                        </label>
                        <input
                          type="text"
                          value={shippingConfig.calle}
                          onChange={(e) =>
                            setShippingConfig({ ...shippingConfig, calle: e.target.value })
                          }
                          placeholder="Calle 123"
                          className="w-full p-1.5 bg-white border border-slate-200 rounded-lg text-xs"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-4 gap-1.5 text-[10px]">
                      <div>
                        <span className="font-bold text-slate-600 block mb-0.5">Peso (g)</span>
                        <input
                          type="number"
                          value={shippingConfig.pesoGramos}
                          onChange={(e) =>
                            setShippingConfig({
                              ...shippingConfig,
                              pesoGramos: parseInt(e.target.value) || 0,
                            })
                          }
                          className="w-full p-1.5 bg-white border border-slate-200 rounded-lg font-bold text-xs"
                        />
                      </div>
                      <div>
                        <span className="font-bold text-slate-600 block mb-0.5">Alto (cm)</span>
                        <input
                          type="number"
                          value={shippingConfig.altoCm}
                          onChange={(e) =>
                            setShippingConfig({
                              ...shippingConfig,
                              altoCm: parseInt(e.target.value) || 1,
                            })
                          }
                          className="w-full p-1.5 bg-white border border-slate-200 rounded-lg font-bold text-xs"
                        />
                      </div>
                      <div>
                        <span className="font-bold text-slate-600 block mb-0.5">Ancho (cm)</span>
                        <input
                          type="number"
                          value={shippingConfig.anchoCm}
                          onChange={(e) =>
                            setShippingConfig({
                              ...shippingConfig,
                              anchoCm: parseInt(e.target.value) || 1,
                            })
                          }
                          className="w-full p-1.5 bg-white border border-slate-200 rounded-lg font-bold text-xs"
                        />
                      </div>
                      <div>
                        <span className="font-bold text-slate-600 block mb-0.5">Largo (cm)</span>
                        <input
                          type="number"
                          value={shippingConfig.largoCm}
                          onChange={(e) =>
                            setShippingConfig({
                              ...shippingConfig,
                              largoCm: parseInt(e.target.value) || 1,
                            })
                          }
                          className="w-full p-1.5 bg-white border border-slate-200 rounded-lg font-bold text-xs"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {shippingMode === 'estimate' && estimate && (
                  <p className="rounded-lg bg-amber-50 p-2 text-xs font-bold text-amber-900">
                    Tarifa estimada · {estimate.zona} · {formatARS(estimate.precioFinal)}
                  </p>
                )}
                {shippingMode === 'error' && <p role="alert" className="text-xs text-red-700">No se pudo consultar MiCorreo. Volvé a activar el envío para reintentar.</p>}
                {shippingMode === null && <p role="status" className="text-xs text-slate-600">Comprobando conexión con MiCorreo…</p>}
                {shippingMode === 'live' && <div className="space-y-2">
                  <button
                    type="button"
                    onClick={quoteShipping}
                    disabled={shippingLoading || !/^[0-9]{4}$/.test(parcel.postal_code)}
                    className="rounded-lg bg-amber-100 px-3 py-2 text-xs font-bold text-amber-900 disabled:opacity-50"
                  >
                    {shippingLoading ? 'Consultando a Correo Argentino…' : 'Cotizar con Correo Argentino'}
                  </button>
                  {shippingError?.key === parcelKey && <p role="alert" className="text-xs text-red-700">{shippingError.message}</p>}
                  {selectedRate && currentQuote && (
                    <label className="block text-xs font-bold text-slate-700">
                      Servicio de Correo Argentino
                      <select value={rateIndex} onChange={event => setRateIndex(Number(event.target.value))} className="mt-1 w-full rounded-lg border p-2">
                        {currentQuote.rates.map((rate, index) => (
                          <option key={index} value={index}>
                            {rate.service} · {formatARS(rate.price)}
                            {rate.days_min > 0 && rate.days_max >= rate.days_min ? ` · ${rate.days_min}–${rate.days_max} días hábiles` : ''}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>}
              </div>
            )}
          </div>

          {/* Totals display */}
          <div className="space-y-1 pt-1">
            {descuentoPct > 0 && (
              <div className="flex justify-between text-xs text-slate-500 font-bold">
                <span>Subtotal</span>
                <span>{formatARS(subtotal)}</span>
              </div>
            )}
            {shippingPrice > 0 && (
              <div className="flex justify-between text-xs text-amber-700 font-bold">
                <span>Envío Correo Argentino</span>
                <span>+{formatARS(shippingPrice)}</span>
              </div>
            )}
            <div className="flex justify-between items-center text-slate-900">
              <span className="text-xs font-black uppercase text-slate-500">Total a Pagar</span>
              <span className="text-2xl font-black text-teal-600">{formatARS(total)}</span>
            </div>
          </div>

          <fieldset className="grid gap-2 rounded-xl border border-slate-200 bg-white p-3 text-sm">
            <legend className="px-1 font-bold">Pago</legend>
            <label className="flex items-center gap-2"><input type="radio" name="modo-cobro-pos" checked={!cobrarAhora} onChange={() => setCobrarAhora(false)} /> Dejar pendiente</label>
            <label className="flex items-center gap-2"><input type="radio" name="modo-cobro-pos" checked={cobrarAhora} onChange={() => setCobrarAhora(true)} /> Cobrar ahora</label>
            {cobrarAhora && <label className="grid gap-1 font-semibold">Medio de pago
              <select value={medioCobro} onChange={event => setMedioCobro(event.target.value)} className="rounded-lg border p-2 font-normal">
                <option value="efectivo">Efectivo</option>
                <option value="transferencia">Transferencia</option>
                <option value="tarjeta">Tarjeta</option>
                <option value="mercado_pago">Mercado Pago</option>
                <option value="otro">Otro</option>
              </select>
            </label>}
          </fieldset>

          {/* Checkout Button */}
          <button
            onClick={handleCheckout}
            disabled={cart.length === 0 || createPedido.isPending}
            className="w-full py-3.5 px-4 bg-teal-600 hover:bg-teal-500 text-white rounded-2xl font-black text-sm flex items-center justify-center gap-2 shadow-lg shadow-teal-600/20 transition disabled:opacity-50"
          >
            {createPedido.isPending ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : (
              <>
                <CreditCard className="h-5 w-5" />
                <span>{cobrarAhora ? 'Registrar venta y cobro' : 'Registrar venta'} ({cart.length} ítems)</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>

      {/* MOBILE FLOATING TICKET BAR (Catalog view) */}
      {mobileView === 'catalog' && cart.length > 0 && (
        <div className="md:hidden fixed bottom-20 left-4 right-4 z-40">
          <button
            type="button"
            onClick={() => setMobileView('ticket')}
            className="w-full bg-slate-900 hover:bg-slate-800 text-white p-3.5 rounded-2xl shadow-2xl border border-slate-700 flex items-center justify-between font-black text-xs transition active:scale-95"
          >
            <div className="flex items-center gap-2.5">
              <span className="h-6 w-6 rounded-lg bg-teal-500 text-white flex items-center justify-center text-[11px] font-black shadow-xs">
                {cart.reduce((s, i) => s + i.cantidad, 0)}
              </span>
              <span className="text-white font-black text-xs">Ver Ticket de Venta</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-teal-400 font-black text-sm">{formatARS(total)}</span>
              <span className="text-[10px] bg-teal-600 text-white px-2.5 py-1 rounded-xl font-bold uppercase tracking-wider">
                Cobrar →
              </span>
            </div>
          </button>
        </div>
      )}


      {/* QUICK ADD ITEM MODAL */}
      {selectedProductForAdd && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-3xl max-w-sm w-full p-6 shadow-2xl border border-slate-200">
            <h3 className="font-extrabold text-base text-slate-900 mb-1">
              Agregar {selectedProductForAdd.nombre}
            </h3>
            <p className="text-xs text-slate-500 mb-4">
              Definí la nota breve con características (club de fútbol, frase, personalización, etc.)
            </p>

            <div className="space-y-3 text-xs">
              {/* Sección de Piezas Opcionales en POS */}
              {parsedModalPiezas.length > 0 && (
                <div className="bg-indigo-50/70 p-3 rounded-2xl border border-indigo-100 space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] font-black text-indigo-950 uppercase tracking-wide">
                      🧩 Piezas del Set
                    </label>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          const allOn: Record<string, boolean> = {}
                          parsedModalPiezas.forEach((p: any) => {
                            allOn[p.id || p.nombre] = true
                          })
                          setPosSelectedPiezas(allOn)
                          updateModalPriceForPiezas(allOn)
                        }}
                        className="text-[10px] font-extrabold text-indigo-600 hover:text-indigo-800 underline"
                      >
                        Todas
                      </button>
                      <span className="text-indigo-300">|</span>
                      <button
                        type="button"
                        onClick={() => {
                          setPosSelectedPiezas({})
                          updateModalPriceForPiezas({})
                        }}
                        className="text-[10px] font-extrabold text-slate-500 hover:text-slate-700 underline"
                      >
                        Ninguna
                      </button>
                    </div>
                  </div>
                  <div className="space-y-1 max-h-36 overflow-y-auto pr-1">
                    {parsedModalPiezas.map((pieza: any) => {
                      const key = pieza.id || pieza.nombre
                      const isChecked = !!posSelectedPiezas[key]
                      return (
                        <label
                          key={key}
                          className={`flex items-center justify-between p-1.5 rounded-lg border transition cursor-pointer text-xs ${
                            isChecked
                              ? 'border-indigo-500 bg-white font-bold text-indigo-950 shadow-2xs'
                              : 'border-slate-200 bg-slate-50/70 text-slate-500'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={(e) => {
                                const nextState: Record<string, boolean> = { ...posSelectedPiezas, [key]: e.target.checked }
                                setPosSelectedPiezas(nextState)
                                updateModalPriceForPiezas(nextState)
                              }}
                              className="w-3.5 h-3.5 rounded accent-indigo-600 shrink-0"
                            />
                            <span className="truncate">{pieza.nombre}</span>
                          </div>
                          <span className="font-extrabold text-indigo-700 shrink-0 ml-1">
                            ${Number(pieza.precio).toLocaleString('es-AR')}
                          </span>
                        </label>
                      )
                    })}
                  </div>
                </div>
              )}

              <div>
                <label className="font-bold text-slate-700 block mb-1">NOTA BREVE (Especificaciones)</label>
                <input
                  type="text"
                  maxLength={50}
                  autoFocus
                  value={quickNota}
                  onChange={(e) => setQuickNota(e.target.value)}
                  placeholder="Ej: Boca Juniors, Frase 'Feliz Día Papa'"
                  className="w-full p-3 bg-slate-50 border border-teal-300 rounded-xl font-bold text-slate-900 text-xs focus:ring-2 focus:ring-teal-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1 text-[11px] flex items-center justify-between">
                  <span>URL DEL ARCHIVO / STL PERSONALIZADO</span>
                  {quickArchivoUrl && (
                    <a
                      href={quickArchivoUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-teal-600 hover:text-teal-700 inline-flex items-center gap-1 font-semibold text-[10px] hover:underline"
                    >
                      <ExternalLink className="h-3 w-3" />
                      Probar enlace
                    </a>
                  )}
                </label>
                <div className="relative">
                  <input
                    type="url"
                    value={quickArchivoUrl}
                    onChange={(e) => setQuickArchivoUrl(e.target.value)}
                    placeholder="https://drive.google.com/... o MakerWorld / Printables"
                    className="w-full p-2.5 pl-8 bg-slate-50 border border-slate-200 rounded-xl font-medium text-slate-800 text-xs focus:ring-2 focus:ring-teal-500 focus:outline-none"
                  />
                  <Link2 className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="font-bold text-slate-700 block mb-1 text-[11px]">Cantidad</label>
                  <input
                    type="number"
                    min="1"
                    value={quickQty}
                    onChange={(e) => {
                      const newQty = parseInt(e.target.value) || 1
                      setQuickQty(newQty)
                      updateModalPriceForPiezas(posSelectedPiezas, newQty)
                    }}
                    className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-900 text-xs"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1 text-[11px]">Precio Unit. ($)</label>
                  <input
                    type="number"
                    step="any"
                    value={quickPrice}
                    onChange={(e) => setQuickPrice(parseFloat(e.target.value) || 0)}
                    className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-900 text-xs"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1 text-[11px]">Costo Unit. ($)</label>
                  <input
                    type="number"
                    step="any"
                    value={quickCosto}
                    onChange={(e) => setQuickCosto(parseFloat(e.target.value) || 0)}
                    placeholder="0.00"
                    className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-900 text-xs"
                  />
                </div>
              </div>

              {selectedProductForAdd.precios_cantidad && selectedProductForAdd.precios_cantidad.length > 0 && (
                <div className="bg-teal-50/80 border border-teal-200/80 rounded-xl p-2.5">
                  <span className="text-[10px] font-black uppercase text-teal-800 tracking-wider block mb-1">
                    📦 Escalas por cantidad disponibles:
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {selectedProductForAdd.precios_cantidad.map((esc: any, idx: number) => {
                      const isActive = quickQty >= Number(esc.cantidad)
                      return (
                        <span
                          key={idx}
                          className={`text-[11px] font-bold px-2 py-0.5 rounded-lg border transition ${
                            isActive
                              ? 'bg-teal-600 text-white border-teal-700 shadow-xs'
                              : 'bg-white text-teal-900 border-teal-200'
                          }`}
                        >
                          ≥ {esc.cantidad} un: ${Number(esc.precio).toLocaleString('es-AR')} {isActive && '✓'}
                        </span>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-5 mt-4 border-t border-slate-100">
              <button
                onClick={() => setSelectedProductForAdd(null)}
                className="px-4 py-2 bg-slate-100 text-slate-700 font-bold rounded-xl text-xs hover:bg-slate-200"
              >
                Cancelar
              </button>
              <button
                onClick={handleConfirmAddToCart}
                className="px-5 py-2 bg-teal-600 text-white font-bold rounded-xl text-xs hover:bg-teal-500 shadow-md"
              >
                Agregar a Venta
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ITEM NOTE EDIT MODAL */}
      {itemNoteModalIndex !== null && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
          <div className="bg-white rounded-3xl max-w-sm w-full p-6 shadow-2xl border border-slate-200">
            <h3 className="font-extrabold text-base text-slate-900 mb-1">Editar Nota Breve</h3>
            <p className="text-xs text-slate-500 mb-4">
              Modifica la especificación o enlace del archivo del ítem.
            </p>

            <div className="space-y-3">
              <div>
                <label className="font-bold text-slate-700 block mb-1 text-[11px]">Nota Breve</label>
                <input
                  type="text"
                  maxLength={50}
                  autoFocus
                  value={tempNoteValue}
                  onChange={(e) => setTempNoteValue(e.target.value)}
                  placeholder="Ej: Marca, Club, Frase personalizada..."
                  className="w-full p-2.5 bg-slate-50 border border-teal-300 rounded-xl font-bold text-slate-900 text-xs focus:ring-2 focus:ring-teal-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1 text-[11px] flex items-center justify-between">
                  <span>URL del Archivo / STL</span>
                  {tempUrlValue && (
                    <a
                      href={tempUrlValue}
                      target="_blank"
                      rel="noreferrer"
                      className="text-teal-600 hover:text-teal-700 inline-flex items-center gap-1 font-semibold text-[10px] hover:underline"
                    >
                      <ExternalLink className="h-2.5 w-2.5" />
                      Probar
                    </a>
                  )}
                </label>
                <div className="relative">
                  <input
                    type="url"
                    value={tempUrlValue}
                    onChange={(e) => setTempUrlValue(e.target.value)}
                    placeholder="https://..."
                    className="w-full p-2.5 pl-8 bg-slate-50 border border-slate-200 rounded-xl font-medium text-slate-800 text-xs focus:ring-2 focus:ring-teal-500 focus:outline-none"
                  />
                  <Link2 className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-4 mt-4 border-t border-slate-100 text-xs">
              <button
                onClick={() => setItemNoteModalIndex(null)}
                className="px-4 py-2 bg-slate-100 text-slate-700 font-bold rounded-xl hover:bg-slate-200"
              >
                Cancelar
              </button>
              <button
                onClick={saveNoteEdit}
                className="px-5 py-2 bg-teal-600 text-white font-bold rounded-xl hover:bg-teal-500 shadow-md"
              >
                Guardar Nota
              </button>
            </div>
          </div>
        </div>
      )}

      {/* QUICK CLIENT CREATION MODAL */}
      {isNewClienteModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
          <div className="max-h-[90dvh] overflow-y-auto bg-white rounded-3xl max-w-sm w-full p-6 shadow-2xl border border-slate-200">
            <h3 className="font-extrabold text-base text-slate-900 mb-3">Nuevo Cliente Rápido</h3>
            <form onSubmit={event => { event.preventDefault(); void createQuickClient() }} className="space-y-3 text-xs">
              <div>
                <label className="font-bold text-slate-700 block mb-1">Nombre Completo</label>
                <input
                  type="text"
                  required
                  disabled={savingClient} value={newClienteNombre}
                  onChange={(e) => setNewClienteNombre(e.target.value)}
                  placeholder="Ej: Juan Pérez"
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-900"
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">Teléfono / WhatsApp</label>
                <input
                  type="text"
                  disabled={savingClient} value={newClienteTelefono}
                  onChange={(e) => setNewClienteTelefono(e.target.value)}
                  placeholder="Ej: 2257..."
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-900"
                />
              </div>

              <label className="block font-bold text-slate-700">
                Correo electrónico (opcional)
                <input type="email" autoComplete="email" maxLength={150} disabled={savingClient} value={newClienteEmail}
                  onChange={event => setNewClienteEmail(event.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-sm text-slate-900" />
              </label>
              <label className="block font-bold text-slate-700">
                Dirección habitual (opcional)
                <input type="text" autoComplete="street-address" maxLength={255} disabled={savingClient} value={newClienteDireccion}
                  onChange={event => setNewClienteDireccion(event.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-sm text-slate-900" />
              </label>

              <div>
                <label className="font-bold text-slate-700 block mb-1">Tipo de Cliente (Tarifa)</label>
                <select
                  disabled={savingClient} value={newClienteTipo}
                  onChange={(e) => setNewClienteTipo(e.target.value as any)}
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-900"
                >
                  <option value="minorista">Minorista (Precio de Lista / Venta)</option>
                  <option value="mayorista">Mayorista (Precio Mayorista / -20%)</option>
                </select>
              </div>

              {contactMatches.length > 0 && (
                <section className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3" aria-label="Clientes con datos coincidentes">
                  <p role="alert" className="font-semibold text-amber-900">Estos datos de contacto ya están cargados. Podés usar una ficha existente o crear otro cliente.</p>
                  <ul className="divide-y divide-amber-200">
                    {contactMatches.map(match => (
                      <li key={match.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                        <span className="min-w-0 break-words text-slate-800">
                          <strong>{match.nombre}</strong>
                          {' · Coincide ' + [match.email ? 'el email' : '', match.telefono ? 'el teléfono' : ''].filter(Boolean).join(' y ')}
                        </span>
                        <button type="button" disabled={savingClient} onClick={() => void selectExistingClient(match.id)}
                          className="rounded-lg border border-amber-300 bg-white px-3 py-2 font-bold text-amber-900 disabled:opacity-50">
                          {loadingClientId === match.id ? 'Cargando…' : 'Usar ' + match.nombre}
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  disabled={savingClient}
                  onClick={closeQuickClient}
                  className="px-4 py-2 bg-slate-100 text-slate-700 font-bold rounded-xl hover:bg-slate-200"
                >
                  Cancelar
                </button>
                {contactMatches.length ? (
                  <button type="button" disabled={savingClient} onClick={() => void createQuickClient(true)}
                    className="rounded-xl bg-teal-600 px-5 py-2 font-bold text-white shadow-md hover:bg-teal-500 disabled:opacity-50">
                    {createCliente.isPending ? 'Guardando…' : 'Crear igualmente'}
                  </button>
                ) : (
                  <button type="submit" disabled={savingClient}
                    className="rounded-xl bg-teal-600 px-5 py-2 font-bold text-white shadow-md hover:bg-teal-500 disabled:opacity-50">
                    {createCliente.isPending ? 'Guardando…' : 'Crear cliente'}
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}

      {isMakerWorldModalOpen && (
        <MakerWorldImportModal isOpen onClose={() => setIsMakerWorldModalOpen(false)} />
      )}

      {/* MODAL ALTA PRODUCTO */}
      <ProductoFormModal
        isOpen={isProductoModalOpen}
        onClose={() => {
          setIsProductoModalOpen(false)
          refetchProds()
        }}
      />

    </div>
  )
}

