// Builds the checkout payload from the cart. Pure, and deliberately kept
// separate from the drawer so the exact shape sent to /api/checkout is pinned by
// a test: the order row, kitchen ticket and printer all depend on it.
//
// A deal is exploded into its units because /api/checkout prices per menu item
// and then lets matchDeals find the bundle. `pendingDeals` records the deals
// alongside so checkout can display one card per deal, but it never changes
// what is charged.

import { lineUnitPrice, type MenuItem } from '@/lib/menu-items'
import type { Cart, CartEntry } from './types'
import { itemIdOfKey } from '@/lib/cart-lines'

export interface CheckoutItem {
  menu_item_id: string
  name: string
  price: number
  quantity: number
  totalPrice: number
  spicy_level?: string
  extras: CartEntry['extras']
  removals: string[]
  additions?: string[]
  notes?: string
}

/** A deal as it appeared in the cart, for display only. */
export interface PendingDeal {
  deal_id: string
  name: string
  price: number
  qty: number
  units: { item_id: string; item_name: string; slot: string }[]
}

export interface CheckoutPayload {
  items: CheckoutItem[]
  deals: PendingDeal[]
}

export function buildCheckoutPayload(cart: Cart, menuItems: MenuItem[]): CheckoutPayload {
  type Line =
    | { kind: 'item'; key: string; entry: CartEntry; item: MenuItem }
    | { kind: 'deal'; key: string; entry: CartEntry; deal: NonNullable<CartEntry['deal']> }

  const lines: Line[] = Object.entries(cart)
    .filter(([, entry]) => entry.qty > 0)
    .flatMap<Line>(([key, entry]) => {
      if (entry.deal) return [{ kind: 'deal', key, entry, deal: entry.deal }]
      const item = menuItems.find((m) => m.id === itemIdOfKey(key))
      return item ? [{ kind: 'item', key, entry, item }] : []
    })

  const items: CheckoutItem[] = lines.flatMap((line) => {
    const { entry } = line
    if (line.kind === 'deal') {
      return line.deal.units.flatMap((u) => {
        const unitItem = menuItems.find((m) => m.id === u.item_id)
        if (!unitItem) return []
        // A unit can carry extras or a priced spice level, so its line price is the
        // unit price the menu would charge — not the bare base price. Sending the base
        // price here made /api/checkout refuse every customised deal unit.
        const unitPrice = lineUnitPrice(unitItem, {
          spicy_level: u.selection.spicy_level,
          extras: u.selection.extras ?? [],
        })
        return Array.from({ length: entry.qty }, () => ({
          menu_item_id: unitItem.id,
          name: unitItem.name,
          price: unitPrice,
          quantity: 1,
          totalPrice: unitPrice,
          spicy_level: u.selection.spicy_level,
          extras: u.selection.extras,
          removals: u.selection.removals,
          additions: u.selection.additions,
          notes: u.selection.notes?.trim() || undefined,
          // Which deal this unit was expanded from, and which cart line built it: two
          // lines of the same deal are two boxes and must never merge into one.
          deal_id: line.deal.id,
          deal_line: line.key,
        }))
      })
    }
    const item = line.item
    const unit = lineUnitPrice(item, entry)
    return {
      menu_item_id: item.id,
      name: item.name,
      price: unit,
      quantity: entry.qty,
      totalPrice: unit * entry.qty,
      spicy_level: entry.spicy_level,
      extras: entry.extras,
      removals: entry.removals,
      additions: entry.additions ?? [],
      notes: entry.notes?.trim() || undefined,
    }
  })

  const deals: PendingDeal[] = lines.flatMap((line) => {
    if (line.kind !== 'deal') return []
    const { entry, deal } = line
    return [{
      deal_id: deal.id,
      name: deal.name,
      price: deal.price,
      qty: entry.qty,
      units: deal.units.map((u) => ({
        item_id: u.item_id,
        item_name: menuItems.find((m) => m.id === u.item_id)?.name ?? u.slot,
        slot: u.slot,
      })),
    }]
  })

  return { items, deals }
}
