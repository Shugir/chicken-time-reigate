import { itemIdOfKey } from '@/lib/cart-lines'
import { matchDeals, type Deal } from '@/lib/deal-engine'
import { lineUnitPrice, type MenuItem } from '@/lib/menu-items'
import type { Cart, CartEntry } from './types'

const round2 = (n: number) => Math.round(n * 100) / 100

// What one cart row costs: qty x (unit price + priced extras), or the deal price the
// line was built at. Every row shows this, so deals and standalone items read alike.
export function cartLinePrice(key: string, entry: CartEntry, items: MenuItem[]): number {
  if (entry.deal) return round2(entry.deal.price * entry.qty)
  const item = items.find((m) => m.id === itemIdOfKey(key))
  if (!item) return 0
  return round2(lineUnitPrice(item, entry) * entry.qty)
}

/**
 * The live deals a cart of loose items completes, found by the matcher /api/checkout charges
 * with. A cart holding a deal box is priced from its boxes alone, there as here.
 */
export function looseDeals(cart: Cart, items: MenuItem[], deals: Deal[]): ReturnType<typeof matchDeals> {
  const lines = Object.entries(cart).filter(([, entry]) => entry.qty > 0)
  return matchDeals(
    lines.map(([key, entry]) => ({ menu_item_id: itemIdOfKey(key), quantity: entry.qty })),
    lines.some(([, entry]) => entry.deal) ? [] : deals,
    new Map(items.map((i) => [i.id, { id: i.id, price: i.price, category: i.category, is_available: i.is_available !== false }])),
  )
}

// Sum of every line's unit price (with extras) times its quantity. A deal line is its
// deal price. The unrounded lines are summed and rounded once, so half-penny prices
// cannot drift the drawer a penny away from /checkout. Given the live deals, whatever the
// loose items complete comes off too.
export function cartTotal(cart: Cart, items: MenuItem[], deals: Deal[] = []): number {
  const exact = Object.entries(cart).reduce((sum, [key, entry]) => {
    if (entry.deal) return sum + entry.deal.price * entry.qty
    const item = items.find((m) => m.id === itemIdOfKey(key))
    return item ? sum + lineUnitPrice(item, entry) * entry.qty : sum
  }, 0)
  return round2(Math.max(0, round2(exact) - looseDeals(cart, items, deals).totalDiscount))
}

export interface CartPricing {
  /** Menu prices before the deal saving: what the items would cost individually. */
  itemsValue: number
  /** The deals' saving, for display only. Never subtracted. */
  saving: number
  /** What the customer pays for the dishes. Deals are already priced into it. */
  total: number
}

/**
 * The drawer's money on the same rule as /checkout: a deal line already sits at its
 * deal price, so subtracting the saving from the line sum charges the discount twice.
 * The saving is a note; `total` is the line sum. It is also capped at what the deal
 * lines themselves could have saved, so a stale or tampered quote cannot invent one.
 */
export function cartPricing(cart: Cart, items: MenuItem[], dealSaving: number): CartPricing {
  const total = cartTotal(cart, items)
  const dealHeadroom = round2(
    Object.values(cart).reduce((sum, entry) => {
      if (!entry.deal || entry.qty <= 0) return sum
      const menuValue = entry.deal.units.reduce((s, u) => {
        const item = items.find((i) => i.id === u.item_id)
        if (!item) return s
        return s + lineUnitPrice(item, { spicy_level: u.selection?.spicy_level, extras: u.selection?.extras ?? [] })
      }, 0)
      return sum + Math.max(0, menuValue - entry.deal.price) * entry.qty
    }, 0),
  )
  const saving = Math.min(Math.max(0, round2(dealSaving)), dealHeadroom, total)
  return { itemsValue: round2(total + saving), saving, total }
}

/** Items in the basket. A deal is one item, however many pieces are in it; a line saved with a broken quantity is none. */
export function cartCount(cart: Cart): number {
  return Object.values(cart).reduce((s, e) => s + (Number.isInteger(e?.qty) && e.qty > 0 ? e.qty : 0), 0)
}
