// Builds the checkout payload from the cart. Pure, and deliberately kept
// separate from the drawer so the exact shape sent to /api/checkout is pinned by
// a test: the order row, kitchen ticket and printer all depend on it.
//
// A deal is expanded into its units because /api/checkout prices per menu item
// and then lets matchDeals find the bundle. Units the kitchen could not tell apart
// travel as ONE row at that quantity: a 29-piece bucket is six rows, not 29, which
// is what kept a four-line family order hitting the server's row cap.
// `pendingDeals` records the deals alongside so checkout can display one card per
// deal, but it never changes what is charged.

import { lineUnitPrice, type MenuItem } from '@/lib/menu-items'
import type { Cart, CartEntry } from './types'
import { itemIdOfKey } from '@/lib/cart-lines'
import type { DealUnit } from './deal-lines'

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
  /** Set on a deal's rows: the deal, and the cart line that built this box. */
  deal_id?: string
  deal_line?: string
  /** Which box of this deal this row belongs to (1, 2, …), numbered per cart line. */
  deal_instance?: number
  /** What one box of this deal cost, so the stored order can print its saving. */
  deal_price?: number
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

const round2 = (n: number) => Math.round(n * 100) / 100

/**
 * Everything that makes two units different to a cook. Two units sharing this key
 * can print as one "8× Chicken" line; anything else stays on its own row.
 */
function unitKey(u: DealUnit): string {
  return JSON.stringify([
    u.item_id,
    (u.selection.spicy_level ?? '').trim(),
    [...new Set((u.selection.removals ?? []).map((r) => r.trim()))].sort(),
    [...new Set((u.selection.additions ?? []).map((a) => a.trim()))].sort(),
    (u.selection.extras ?? []).map((e) => `${e.category ?? ''}:${e.name}x${e.qty ?? 1}`).sort(),
    (u.selection.notes ?? '').trim(),
  ])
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

  // One box per cart line: the first line met for a deal is box 1, the next box 2.
  const boxes = new Map<string, number>()

  const items: CheckoutItem[] = lines.flatMap((line) => {
    const { entry } = line
    if (line.kind === 'deal') {
      const instance = (boxes.get(line.deal.id) ?? 0) + 1
      boxes.set(line.deal.id, instance)

      // Group identical units, first appearance first, so a customised unit keeps its
      // own row and its own note — it never lends either to its siblings.
      const grouped = new Map<string, { unit: DealUnit; item: MenuItem; quantity: number }>()
      for (const u of line.deal.units) {
        const unitItem = menuItems.find((m) => m.id === u.item_id)
        if (!unitItem) continue
        const key = unitKey(u)
        const found = grouped.get(key)
        if (found) found.quantity += entry.qty
        else grouped.set(key, { unit: u, item: unitItem, quantity: entry.qty })
      }

      return [...grouped.values()].map(({ unit: u, item: unitItem, quantity }) => {
        // A unit can carry extras or a priced spice level, so its line price is the
        // unit price the menu would charge — not the bare base price. Sending the base
        // price here made /api/checkout refuse every customised deal unit.
        const unitPrice = lineUnitPrice(unitItem, {
          spicy_level: u.selection.spicy_level,
          extras: u.selection.extras ?? [],
        })
        return {
          menu_item_id: unitItem.id,
          name: unitItem.name,
          price: unitPrice,
          quantity,
          totalPrice: round2(unitPrice * quantity),
          spicy_level: u.selection.spicy_level,
          extras: u.selection.extras,
          removals: u.selection.removals,
          additions: u.selection.additions,
          notes: u.selection.notes?.trim() || undefined,
          deal_id: line.deal.id,
          deal_line: line.key,
          deal_instance: instance,
          deal_price: round2(line.deal.price),
        }
      })
    }
    const item = line.item
    const unit = lineUnitPrice(item, entry)
    return {
      menu_item_id: item.id,
      name: item.name,
      price: unit,
      quantity: entry.qty,
      totalPrice: round2(unit * entry.qty),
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
