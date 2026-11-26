import { itemIdOfKey } from '@/lib/cart-lines'
import { lineUnitPrice, type MenuItem } from '@/lib/menu-items'
import { lineUnits } from './deal-lines'
import type { Cart } from './types'

/** Sum of every line's unit price (with extras) times its quantity. A deal line is its deal price. */
export function cartTotal(cart: Cart, items: MenuItem[]): number {
  return Object.entries(cart).reduce((sum, [key, entry]) => {
    if (entry.deal) return sum + entry.deal.price * entry.qty
    const item = items.find((m) => m.id === itemIdOfKey(key))
    if (!item) return sum
    return sum + lineUnitPrice(item, entry) * entry.qty
  }, 0)
}

/** Total units in the cart: a deal line counts its units, so the pill's count still adds up. */
export function cartCount(cart: Cart): number {
  return Object.values(cart).reduce((s, e) => s + lineUnits(e), 0)
}
