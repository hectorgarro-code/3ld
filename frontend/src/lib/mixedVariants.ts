import { obtenerPrecioPorCantidad } from './pricing'

type Line = {
  id: string | number
  combinable?: boolean
  price: number
  basePrice?: number
  qty: number
  precios_cantidad?: { cantidad: number; precio: number }[]
}

export const variantCents = (price: number, quantity: number) =>
  Math.round(price * 100 * quantity)

// Preserve the cart order used by CheckoutQuote when distributing fractional cents.
export function repriceVariants<T extends Line>(items: T[]): T[] {
  const groups = new Map<string, { total: number; seen: number; line: T }>()
  for (const line of items) {
    if (!line.combinable) continue
    const id = String(line.id)
    const group = groups.get(id) ?? { total: 0, seen: 0, line }
    group.total += line.qty
    group.line = line
    groups.set(id, group)
  }
  return items.map(item => {
    const group = groups.get(String(item.id))
    if (!item.combinable || !group) return item
    const { basePrice, precios_cantidad } = group.line
    const rate = obtenerPrecioPorCantidad(precios_cantidad, group.total) ?? basePrice ?? group.line.price
    const before = variantCents(rate, group.seen)
    group.seen += item.qty
    const cents = variantCents(rate, group.seen) - before
    return { ...item, basePrice, precios_cantidad, price: cents / (100 * item.qty) }
  })
}
