import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useForm, useFieldArray } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useProveedores } from '@/hooks/useProveedores'
import { useProductos } from '@/hooks/useProductos'
import { useCreateCompra } from '@/hooks/useCompras'
import { toast } from '@/store/toastStore'
import { ArrowLeft, Plus, Trash2, Loader2, PackagePlus, Save, Truck } from 'lucide-react'
import { formatARS } from '@/lib/cost-calculator'
import { ProductoFormModal } from '@/components/productos/ProductoFormModal'
import { formControl, formLabel, formPrimary, formSecondary } from '@/components/ui/formStyles'

const panel = 'rounded-3xl border border-slate-200/80 bg-white p-4 card-shadow sm:p-6'
const fieldError = 'mt-1 text-sm text-red-700'

const nuevaCompraSchema = z.object({
  proveedor_id: z.coerce.number().min(1, 'Seleccioná un proveedor'),
  fecha: z.string(),
  numero_comprobante: z.string().optional(),
  notas: z.string().optional(),
  items: z
    .array(
      z.object({
        producto_id: z.coerce.number().min(1, 'Seleccioná un artículo'),
        cantidad: z.coerce.number().min(1, 'Mínimo 1'),
        precio_unitario: z.coerce.number().min(0, 'Precio inválido'),
      })
    )
    .min(1, 'Agregá al menos un ítem'),
})

type NuevaCompraForm = z.infer<typeof nuevaCompraSchema>

export default function NuevaCompraPage() {
  const navigate = useNavigate()
  const createCompra = useCreateCompra()
  const { data: proveedores } = useProveedores({ per_page: 100 })
  const { data: productos } = useProductos({ per_page: 200 })
  
  const [isProductoModalOpen, setIsProductoModalOpen] = useState(false)

  const { register, control, handleSubmit, watch, formState: { errors } } = useForm({
    resolver: zodResolver(nuevaCompraSchema),
    defaultValues: {
      fecha: new Date().toISOString().split('T')[0],
      items: [{ producto_id: 0, cantidad: 1, precio_unitario: 0 }],
    },
  })

  const { fields, append, remove } = useFieldArray({ control, name: 'items' })
  const items = watch('items')
  const total = items.reduce(
    (sum: number, item: any) => sum + Number(item.cantidad || 0) * Number(item.precio_unitario || 0),
    0
  )

  const onSubmit = async (data: NuevaCompraForm) => {
    try {
      await createCompra.mutateAsync(data as any)
      toast('Compra registrada exitosamente', 'success')
      navigate('/compras')
    } catch {
      toast('Error al registrar compra', 'error')
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5 pb-6">
      <button type="button" onClick={() => navigate(-1)} className={formSecondary}>
        <ArrowLeft aria-hidden="true" className="size-4" />
        Volver
      </button>

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
        <section aria-labelledby="compra-datos" className={panel}>
          <h2 id="compra-datos" className="mb-4 flex items-center gap-2 text-base font-bold text-slate-800">
            <span className="inline-flex size-9 items-center justify-center rounded-xl bg-amber-100 text-amber-800">
              <Truck aria-hidden="true" className="size-5" />
            </span>
            Datos de la compra
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="compra-proveedor" className={formLabel}>Proveedor</label>
              <select id="compra-proveedor" {...register('proveedor_id')} aria-invalid={!!errors.proveedor_id} aria-describedby={errors.proveedor_id ? 'compra-proveedor-error' : undefined} className={formControl}>
                <option value="">Seleccioná un proveedor</option>
                {proveedores?.data.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
              </select>
              {errors.proveedor_id && <p id="compra-proveedor-error" className={fieldError}>{errors.proveedor_id.message}</p>}
            </div>
            <div>
              <label htmlFor="compra-fecha" className={formLabel}>Fecha</label>
              <input id="compra-fecha" type="date" {...register('fecha')} className={formControl} />
            </div>
            <div>
              <label htmlFor="compra-comprobante" className={formLabel}>N.º de comprobante</label>
              <input id="compra-comprobante" {...register('numero_comprobante')} className={formControl} />
            </div>
            <div>
              <label htmlFor="compra-notas" className={formLabel}>Notas</label>
              <input id="compra-notas" {...register('notas')} className={formControl} />
            </div>
          </div>
        </section>

        <section aria-labelledby="compra-articulos" className={panel}>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 id="compra-articulos" className="text-base font-bold text-slate-800">Artículos comprados</h2>
            <button type="button" onClick={() => setIsProductoModalOpen(true)} className={formSecondary}>
              <PackagePlus aria-hidden="true" className="size-4" />
              Nuevo producto
            </button>
          </div>

          <div className="space-y-3">
            {fields.map((field, i) => {
              const rowId = `compra-articulo-${field.id}`
              const itemErrors = errors.items?.[i]
              return (
                <fieldset key={field.id} className="rounded-2xl border border-slate-200 bg-slate-50 p-3 sm:p-4">
                  <legend className="px-1 text-sm font-semibold text-slate-700">Artículo {i + 1}</legend>
                  <div className="grid grid-cols-2 gap-3 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
                    <div className="col-span-2 md:col-span-1">
                      <label htmlFor={`${rowId}-producto`} className={formLabel}>Producto</label>
                      <select id={`${rowId}-producto`} {...register(`items.${i}.producto_id`)} aria-invalid={!!itemErrors?.producto_id} aria-describedby={itemErrors?.producto_id ? `${rowId}-producto-error` : undefined} className={formControl}>
                        <option value={0}>Seleccioná un artículo</option>
                        {productos?.data.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
                      </select>
                      {itemErrors?.producto_id && <p id={`${rowId}-producto-error`} className={fieldError}>{itemErrors.producto_id.message}</p>}
                    </div>
                    <div>
                      <label htmlFor={`${rowId}-cantidad`} className={formLabel}>Cantidad</label>
                      <input id={`${rowId}-cantidad`} type="number" min={1} {...register(`items.${i}.cantidad`)} aria-invalid={!!itemErrors?.cantidad} aria-describedby={itemErrors?.cantidad ? `${rowId}-cantidad-error` : undefined} className={formControl} />
                      {itemErrors?.cantidad && <p id={`${rowId}-cantidad-error`} className={fieldError}>{itemErrors.cantidad.message}</p>}
                    </div>
                    <div>
                      <label htmlFor={`${rowId}-costo`} className={formLabel}>Costo unitario ($)</label>
                      <input id={`${rowId}-costo`} type="number" step="0.01" min={0} {...register(`items.${i}.precio_unitario`)} aria-invalid={!!itemErrors?.precio_unitario} aria-describedby={itemErrors?.precio_unitario ? `${rowId}-costo-error` : undefined} className={formControl} />
                      {itemErrors?.precio_unitario && <p id={`${rowId}-costo-error`} className={fieldError}>{itemErrors.precio_unitario.message}</p>}
                    </div>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-x-2">
                    {fields.length > 1 && (
                      <button type="button" aria-label={`Quitar artículo ${i + 1}`} onClick={() => remove(i)} className="inline-flex min-h-11 items-center gap-2 rounded-xl px-2 text-sm font-semibold text-red-700 hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-red-700">
                        <Trash2 aria-hidden="true" className="size-4" />
                        Quitar
                      </button>
                    )}
                    <p className="ml-auto text-sm font-semibold text-slate-700">
                      Subtotal <span className="ml-1 font-bold tabular-nums text-slate-900">{formatARS(Number(items[i]?.cantidad || 0) * Number(items[i]?.precio_unitario || 0))}</span>
                    </p>
                  </div>
                </fieldset>
              )
            })}
          </div>
          {errors.items?.message && <p className={fieldError}>{errors.items.message}</p>}
          <button type="button" onClick={() => append({ producto_id: 0, cantidad: 1, precio_unitario: 0 })} className={`${formSecondary} mt-4 text-primary`}>
            <Plus aria-hidden="true" className="size-4" />
            Agregar artículo
          </button>
        </section>

        <footer className={`${panel} flex flex-wrap items-center justify-between gap-4`}>
          <div>
            <p className="text-sm font-semibold text-slate-700">Total de la compra</p>
            <output className="text-2xl font-bold tabular-nums text-primary">{formatARS(total)}</output>
          </div>
          <div className="flex w-full flex-wrap justify-end gap-2 sm:w-auto">
            <button type="button" onClick={() => navigate(-1)} disabled={createCompra.isPending} className={formSecondary}>Cancelar</button>
            <button type="submit" disabled={createCompra.isPending} className={formPrimary}>
              {createCompra.isPending ? <Loader2 aria-hidden="true" className="size-4 animate-spin" /> : <Save aria-hidden="true" className="size-4" />}
              {createCompra.isPending ? 'Guardando…' : 'Guardar compra'}
            </button>
          </div>
        </footer>
      </form>

      <ProductoFormModal isOpen={isProductoModalOpen} onClose={() => setIsProductoModalOpen(false)} />
    </div>
  )
}
