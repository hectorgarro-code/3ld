import { useEffect, useId, useRef, useState } from 'react'
import { useUpdatePedidoItem } from '@/hooks/usePedidos'
import { toast } from '@/store/toastStore'
import { formatARS } from '@/lib/cost-calculator'
import { X, Save, Loader2, ExternalLink, Pencil } from 'lucide-react'
import { dialogHeader, dialogIconButton, dialogSurface } from '@/components/ui/dialogStyles'
import { formControl, formLabel, formPrimary, formSecondary } from '@/components/ui/formStyles'
import type { PedidoItem, PedidoItemFlattened } from '@/types'

interface EditItemModalProps {
  item: PedidoItem | PedidoItemFlattened
  onClose: () => void
  onSuccess?: () => void
}

export function EditItemModal({ item, onClose, onSuccess }: EditItemModalProps) {
  const updateItem = useUpdatePedidoItem()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const fieldId = useId()
  const descriptionRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    dialog?.showModal()
    descriptionRef.current?.focus()
    return () => dialog?.close()
  }, [])

  function closeDialog() {
    dialogRef.current?.close()
    onClose()
  }

  const [descripcion, setDescripcion] = useState(
    item.descripcion ?? (item as any).producto_nombre ?? ''
  )
  const [notas, setNotas] = useState(item.notas ?? '')
  const [archivoUrl, setArchivoUrl] = useState(item.archivo_url ?? '')
  const [cantidad, setCantidad] = useState<number>(Number(item.cantidad) || 1)
  const [precioUnit, setPrecioUnit] = useState<number>(
    Number(item.precio_unit ?? (item as any).precio_unitario ?? 0)
  )
  const [costoUnit, setCostoUnit] = useState<string>(
    item.costo_unitario != null ? String(item.costo_unitario) : ''
  )
  const [descuentoPct, setDescuentoPct] = useState<number>(
    Number(item.descuento_pct) || 0
  )

  const subtotal = cantidad * precioUnit * (1 - descuentoPct / 100)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      await updateItem.mutateAsync({
        id: item.id,
        payload: {
          descripcion: descripcion.trim() || undefined,
          notas: notas.trim() || undefined,
          archivo_url: archivoUrl.trim() || null,
          cantidad: Number(cantidad),
          precio_unit: Number(precioUnit),
          costo_unitario: costoUnit !== '' ? Number(costoUnit) : null,
          descuento_pct: Number(descuentoPct),
        },
      })
      toast('Ítem actualizado correctamente', 'success')
      onSuccess?.()
      closeDialog()
    } catch (err: any) {
      toast(err.response?.data?.message || 'Error al actualizar el ítem', 'error')
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={`${fieldId}-title`}
      className={`${dialogSurface} max-w-xl`}
      onCancel={(event) => {
        event.preventDefault()
        if (!updateItem.isPending) closeDialog()
      }}
    >
      <header className={dialogHeader}>
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Pencil aria-hidden="true" className="size-5" />
          </span>
          <h2 id={`${fieldId}-title`} className="text-lg font-bold">Editar artículo del pedido</h2>
        </div>
        <button type="button" aria-label="Cerrar edición" className={dialogIconButton} onClick={closeDialog} disabled={updateItem.isPending}>
          <X aria-hidden="true" className="size-5" />
        </button>
      </header>

      <form onSubmit={handleSubmit}>
        <div className="space-y-5 px-4 py-5 sm:px-6">
          <fieldset className="space-y-3">
            <legend className="mb-2 font-bold">Detalle del artículo</legend>
            <div>
              <label htmlFor={`${fieldId}-descripcion`} className={formLabel}>Descripción</label>
              <input ref={descriptionRef} id={`${fieldId}-descripcion`} value={descripcion} onChange={(e) => setDescripcion(e.target.value)} className={formControl} />
            </div>
            <div>
              <label htmlFor={`${fieldId}-notas`} className={formLabel}>Nota del pedido</label>
              <input id={`${fieldId}-notas`} value={notas} onChange={(e) => setNotas(e.target.value)} className={formControl} />
            </div>
            <div>
              <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                <label htmlFor={`${fieldId}-stl`} className={formLabel}>Enlace al archivo STL</label>
                {archivoUrl && (
                  <a href={archivoUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-8 items-center gap-1 rounded-md text-xs font-semibold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-primary">
                    <ExternalLink aria-hidden="true" className="size-3" />
                    Abrir enlace
                  </a>
                )}
              </div>
              <input type="url" id={`${fieldId}-stl`} value={archivoUrl} onChange={(e) => setArchivoUrl(e.target.value)} placeholder="https://" className={formControl} />
            </div>
          </fieldset>

          <fieldset className="grid grid-cols-2 gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-3 sm:p-4">
            <legend className="px-1 font-bold">Cantidad y precio</legend>
            <div>
              <label htmlFor={`${fieldId}-cantidad`} className={formLabel}>Cantidad</label>
              <input id={`${fieldId}-cantidad`} type="number" min="0.01" step="any" required value={cantidad} onChange={(e) => setCantidad(parseFloat(e.target.value) || 0)} className={formControl} />
            </div>
            <div>
              <label htmlFor={`${fieldId}-precio`} className={formLabel}>Precio unitario ($)</label>
              <input id={`${fieldId}-precio`} type="number" min="0" step="any" required value={precioUnit} onChange={(e) => setPrecioUnit(parseFloat(e.target.value) || 0)} className={formControl} />
            </div>
            <div>
              <label htmlFor={`${fieldId}-costo`} className={formLabel}>Costo unitario ($)</label>
              <input id={`${fieldId}-costo`} type="number" min="0" step="any" value={costoUnit} onChange={(e) => setCostoUnit(e.target.value)} className={formControl} />
            </div>
            <div>
              <label htmlFor={`${fieldId}-descuento`} className={formLabel}>Descuento (%)</label>
              <input id={`${fieldId}-descuento`} type="number" min="0" max="100" step="any" value={descuentoPct} onChange={(e) => setDescuentoPct(parseFloat(e.target.value) || 0)} className={formControl} />
            </div>
          </fieldset>
        </div>

        <footer className="sticky bottom-0 space-y-3 border-t border-slate-100 bg-white px-4 py-3 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-x-3 rounded-xl bg-primary/10 px-3 py-2 text-primary">
            <span className="text-sm font-semibold">Subtotal del artículo</span>
            <output className="text-lg font-bold tabular-nums">{formatARS(subtotal)}</output>
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={closeDialog} disabled={updateItem.isPending} className={formSecondary}>Cancelar</button>
            <button type="submit" disabled={updateItem.isPending} className={formPrimary}>
              {updateItem.isPending ? <Loader2 aria-hidden="true" className="size-4 animate-spin" /> : <Save aria-hidden="true" className="size-4" />}
              {updateItem.isPending ? 'Guardando…' : 'Guardar cambios'}
            </button>
          </div>
        </footer>
      </form>
    </dialog>
  )
}
