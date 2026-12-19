import { repriceVariants } from '@/lib/mixedVariants'
import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import { getKitFigureCount } from '@/lib/productKit'
import { obtenerPrecioPorCantidad } from '@/lib/pricing'

export interface CartItem {
  id: string | number
  title: string
  price: number
  figuras_por_kit?: number | null
  basePrice?: number
  selectedPieceIds?: string[]
  combinable?: boolean
  personalizedName?: string
  image: string
  color: string
  weightGrams: number
  qty: number
  precios_cantidad?: { cantidad: number; precio: number }[]
}

interface CartState {
  cart: CartItem[]
  addToCart: (
    product: {
      id: string | number
      title: string
      price: number
      figuras_por_kit?: number | null
      basePrice?: number
      selectedPieceIds?: string[]
      combinable?: boolean
      personalizedName?: string
      image: string
      weightGrams?: number
      precios_cantidad?: { cantidad: number; precio: number }[] | any
    },
    qty?: number,
    color?: string
  ) => void
  updateCartQty: (id: string | number, color: string, delta: number, selectedPieceIds?: string[], personalizedName?: string) => void
  removeCartItem: (id: string | number, color: string, selectedPieceIds?: string[], personalizedName?: string) => void
  applyQuote: (prices: number[]) => void
  clearCart: () => void
}

const variantKey = (ids?: string[]) => JSON.stringify([...(ids || [])].sort())

export const useCartStore = create<CartState>()(
  persist(
    (set) => ({
      cart: [],

      addToCart: (product, qty = 1, color = 'Negro Mate') => {
        set((state) => {
          const rawEscalas = (product as any).precios_cantidad
          const escalas = Array.isArray(rawEscalas)
            ? rawEscalas
            : (typeof rawEscalas === 'string' ? JSON.parse(rawEscalas || '[]') : [])

          const basePrice = product.basePrice !== undefined ? product.basePrice : product.price
          const existing = state.cart.find((item) => item.id === product.id && item.color === color && item.personalizedName === product.personalizedName && variantKey(item.selectedPieceIds) === variantKey(product.selectedPieceIds))

          if (existing) {
            const newQty = existing.qty + qty
            const tierPrice = obtenerPrecioPorCantidad(existing.precios_cantidad || escalas, newQty) ?? (existing.basePrice ?? basePrice)
            return {
              cart: repriceVariants(state.cart.map((item) =>
                item === existing
                  ? { ...item, ...(product.combinable ? {basePrice, precios_cantidad: escalas} : {}), qty: newQty, price: tierPrice, figuras_por_kit: getKitFigureCount(product) ?? 0 }
                  : item
              )),
            }
          }

          const tierPrice = obtenerPrecioPorCantidad(escalas, qty) ?? basePrice
          return {
            cart: repriceVariants([
              ...state.cart,
              {
                id: product.id,
                selectedPieceIds: product.selectedPieceIds,
                combinable: product.combinable,
                personalizedName: product.personalizedName,
                title: product.title,
                figuras_por_kit: getKitFigureCount(product) ?? 0,
                price: tierPrice,
                basePrice: basePrice,
                image: product.image,
                color: color,
                precios_cantidad: escalas,
                weightGrams:
                  product.weightGrams && Number(product.weightGrams) > 0
                    ? Number(product.weightGrams)
                    : 120,
                qty: qty,
              },
            ]),
          }
        })
      },

      updateCartQty: (id, color, delta, selectedPieceIds, personalizedName) => {
        set((state) => ({
          cart: repriceVariants(state.cart
            .map((item) => {
              if (item.id === id && item.color === color && item.personalizedName === personalizedName && variantKey(item.selectedPieceIds) === variantKey(selectedPieceIds)) {
                const newQty = item.qty + delta
                if (newQty <= 0) return null
                const base = item.basePrice ?? item.price
                const tierPrice = obtenerPrecioPorCantidad(item.precios_cantidad, newQty) ?? base
                return { ...item, qty: newQty, price: tierPrice }
              }
              return item
            })
            .filter(Boolean) as CartItem[]),
        }))
      },

      removeCartItem: (id, color, selectedPieceIds, personalizedName) => {
        set((state) => ({
          cart: repriceVariants(state.cart.filter((item) => !(item.id === id && item.color === color && item.personalizedName === personalizedName && variantKey(item.selectedPieceIds) === variantKey(selectedPieceIds)))),
        }))
      },

      applyQuote: (prices) => set((state) => ({ cart: state.cart.map((item, index) => ({ ...item, price: prices[index] ?? item.price })) })),

      clearCart: () => {
        set({ cart: [] })
      },
    }),
    {
      name: '3ld_react_cart',
      storage: createJSONStorage(() => localStorage),
    }
  )
)
