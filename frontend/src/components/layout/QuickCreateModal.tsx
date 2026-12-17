import { useEffect, useState, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { X, Camera, ImagePlus, Loader2, ArrowLeft, Sparkles, Bot, ClipboardList, Wallet, CreditCard, ShoppingBag, Truck } from 'lucide-react'
import { compressImage } from '@/lib/imageUtils'
import { toast } from '@/store/toastStore'
import { cn } from '@/lib/utils'
import { dialogHeader, dialogIconButton, dialogSurface } from '@/components/ui/dialogStyles'
import { useCobroRapido } from '@/components/clientes/CobroRapido'

interface QuickCreateModalProps {
  isOpen: boolean
  onClose: () => void
  onOpenProductForm: (initialImages?: string[]) => void
}

type Step = 'select-type' | 'product-image'

export function QuickCreateModal({ isOpen, onClose, onOpenProductForm }: QuickCreateModalProps) {
  const navigate = useNavigate()
  const abrirCobro = useCobroRapido()
  const [step, setStep] = useState<Step>('select-type')
  const [isCompressing, setIsCompressing] = useState(false)

  const cameraInputRef = useRef<HTMLInputElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const dialogRef = useRef<HTMLDialogElement>(null)
  const volverRef = useRef<HTMLButtonElement>(null)
  const nuevoProductoRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (isOpen && dialog && !dialog.open) dialog.showModal()
    if (!isOpen && dialog?.open) dialog.close()
    return () => dialog?.close()
  }, [isOpen])

  function volverAlMenu() {
    setStep('select-type')
    requestAnimationFrame(() => nuevoProductoRef.current?.focus())
  }

  useEffect(() => {
    if (step === 'product-image') volverRef.current?.focus()
  }, [step])

  const handleClose = () => {
    dialogRef.current?.close()
    setStep('select-type')
    onClose()
  }

  const handleSelectCompra = () => {
    handleClose()
    navigate('/compras/nueva')
  }

  const handleSelectProducto = () => {
    setStep('product-image')
  }

  const handleSelectIA = () => {
    handleClose()
    navigate('/productos?importMakerWorld=true')
  }

  const handleFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return
    setIsCompressing(true)
    try {
      const compressedImages: string[] = []
      for (let i = 0; i < files.length; i++) {
        const compressed = await compressImage(files[i])
        compressedImages.push(compressed)
      }
      handleClose()
      onOpenProductForm(compressedImages)
      toast(`${compressedImages.length} foto(s) cargada(s)`, 'success')
    } catch (error) {
      toast('Error al procesar las imágenes', 'error')
    } finally {
      setIsCompressing(false)
    }
  }

  const handleSkipImage = () => {
    handleClose()
    onOpenProductForm([])
  }

  return (
    <dialog ref={dialogRef} aria-labelledby="quick-create-title" className={cn(dialogSurface, 'max-w-lg')}
      onCancel={event => { event.preventDefault(); handleClose() }}>
      {/* Hidden file inputs */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        multiple
        className="hidden"
        onChange={(e) => handleFilesSelected(e.target.files)}
      />
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => handleFilesSelected(e.target.files)}
      />

        <header className={dialogHeader}>
          <div className="flex items-center gap-2">
            {step === 'product-image' && (
              <button
                type="button"
                ref={volverRef}
                onClick={volverAlMenu}
                className={dialogIconButton}
                aria-label="Volver"
              >
                <ArrowLeft className="h-5 w-5" />
              </button>
            )}
            <h2 id="quick-create-title" className="text-lg font-extrabold text-slate-900">
              {step === 'select-type' ? 'Crear nuevo' : 'Foto del producto'}
            </h2>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className={dialogIconButton}
            aria-label="Cerrar menú Crear nuevo"
          >
            <X className="h-5 w-5" />
          </button>
        </header>

        <div className="p-4 sm:p-6">
          {step === 'select-type' ? (
            <div className="grid gap-2.5">
              {[
                { etiqueta: 'Nuevo pedido', detalle: 'Cargar un pedido para el taller', icono: ClipboardList, color: 'bg-gradient-to-br from-indigo-500 to-indigo-700', abrir: () => { handleClose(); navigate('/pedidos/nuevo') } },
                { etiqueta: 'Nuevo cobro', detalle: 'Aplicar un pago a un pedido o a cuenta', icono: Wallet, color: 'bg-gradient-to-br from-violet-500 to-violet-700', abrir: () => { handleClose(); abrirCobro() } },
                { etiqueta: 'Venta POS', detalle: 'Registrar una venta de mostrador', icono: CreditCard, color: 'bg-gradient-to-br from-teal-600 to-teal-800', abrir: () => { handleClose(); navigate('/pos') } },
                { etiqueta: 'Nuevo producto', detalle: 'Agregar un artículo al catálogo', icono: ShoppingBag, color: 'bg-gradient-to-br from-emerald-700 to-indigo-600', abrir: handleSelectProducto },
                { etiqueta: 'Registrar compra', detalle: 'Cargar insumos, materiales o reposición', icono: Truck, color: 'bg-gradient-to-br from-amber-600 to-orange-700', abrir: handleSelectCompra },
                { etiqueta: 'Cargar con IA (MakerWorld)', detalle: 'Importar datos y fotos de un modelo', icono: Bot, color: 'bg-gradient-to-br from-cyan-600 to-cyan-800', abrir: handleSelectIA, importar: true },
              ].map(({ etiqueta, detalle, icono: Icono, color, abrir, importar }) => (
                <button key={etiqueta} type="button" onClick={abrir}
                  ref={etiqueta === 'Nuevo producto' ? nuevoProductoRef : undefined}
                  className={cn(
                    'group flex min-h-[4.25rem] w-full items-center gap-3.5 rounded-2xl border px-3.5 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:px-4',
                    importar ? 'border-cyan-200 bg-cyan-50/70 hover:bg-cyan-100' : 'border-slate-200/80 bg-slate-50/70 hover:border-indigo-200 hover:bg-indigo-50/60',
                  )}>
                  <span className={cn('grid size-10 shrink-0 place-items-center rounded-xl text-white shadow-sm sm:size-11', color)}>
                    <Icono size={19} aria-hidden="true" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-extrabold text-slate-900">{etiqueta}</span>
                    <span className="mt-0.5 block text-xs leading-snug text-slate-600">{detalle}</span>
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="text-center mb-4">
                <div className="inline-flex items-center justify-center h-12 w-12 rounded-full bg-secondary/10 text-secondary mb-2">
                  <Sparkles className="h-6 w-6" />
                </div>
                <h3 className="text-base font-black text-slate-800">
                  Comencemos con las fotos
                </h3>
                <p className="text-xs text-slate-500 mt-1 max-w-xs mx-auto">
                  Seleccioná o tomá fotos del producto, o utilizá nuestra IA para importar.
                </p>
              </div>

              {isCompressing ? (
                <div className="py-8 text-center space-y-3">
                  <Loader2 className="h-8 w-8 animate-spin text-primary mx-auto" />
                  <p className="text-xs font-bold text-slate-600">Procesando y optimizando imágenes...</p>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    {/* Button: Camera */}
                    <button
                      onClick={() => cameraInputRef.current?.click()}
                      className="flex flex-col items-center justify-center p-4 rounded-2xl border-2 border-slate-100 bg-slate-50 hover:bg-primary/5 hover:border-primary transition-all group"
                    >
                      <div className="h-10 w-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center mb-1.5 group-hover:scale-110 transition-transform">
                        <Camera className="h-5 w-5" />
                      </div>
                      <span className="text-xs font-bold text-slate-800 group-hover:text-primary">
                        Abrir Cámara
                      </span>
                      <span className="text-[10px] text-slate-400 mt-0.5">Tomar foto</span>
                    </button>

                    {/* Button: Gallery */}
                    <button
                      onClick={() => fileInputRef.current?.click()}
                      className="flex flex-col items-center justify-center p-4 rounded-2xl border-2 border-slate-100 bg-slate-50 hover:bg-secondary/5 hover:border-secondary transition-all group"
                    >
                      <div className="h-10 w-10 rounded-xl bg-secondary/10 text-secondary flex items-center justify-center mb-1.5 group-hover:scale-110 transition-transform">
                        <ImagePlus className="h-5 w-5" />
                      </div>
                      <span className="text-xs font-bold text-slate-800 group-hover:text-secondary">
                        Galería
                      </span>
                      <span className="text-[10px] text-slate-400 mt-0.5">Seleccionar varias</span>
                    </button>
                  </div>

                  {/* Button: Importar con IA */}
                  <button
                    type="button"
                    onClick={handleSelectIA}
                    className="w-full flex items-center justify-center gap-2 p-3 rounded-xl border-2 border-cyan-200 bg-gradient-to-r from-cyan-600 to-cyan-500 text-white font-bold text-xs shadow-md hover:brightness-110 transition-all active:scale-98"
                  >
                    <Bot className="h-4 w-4" />
                    <span>Cargar / Importar con IA (MakerWorld)</span>
                  </button>
                </div>
              )}

              <div className="pt-2 border-t border-slate-100 text-center">
                <button
                  type="button"
                  onClick={handleSkipImage}
                  disabled={isCompressing}
                  className="text-xs font-bold text-slate-400 hover:text-slate-600 transition-colors py-1 px-3 rounded-lg"
                >
                  Saltar fotos y cargar datos directamente
                </button>
              </div>
            </div>
          )}
        </div>
    </dialog>
  )
}
