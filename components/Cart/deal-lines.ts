// A completed deal goes into the cart as one line, not one line per unit, so the customer
// sees "Combo Bucket £24.99" and edits it rather than re-picking four separate items.

import { matchDeals, type Deal, type MenuItemLite } from '@/lib/deal-engine'
import { itemIdOfKey } from '@/lib/cart-lines'
import type { MenuItem } from '@/lib/menu-items'
import type { CartEntry, Cart } from './types'

/** One unit inside a deal. `slot` is the slot's label, for display. */
export interface DealUnit {
  item_id: string
  slot: string
  selection: { spicy_level?: string; removals: string[]; additions: string[]; extras: CartEntry['extras']; notes?: string }
}

export interface DealLine {
  id: string
  name: string
  price: number
  units: DealUnit[]
  imageUrl: string | null
}

/** Deal lines are keyed `deal:<id>:<units>`, so identical deals stack on one line. */
export const isDealKey = (key: string) => key.startsWith('deal:')

/** The deal id inside a deal line key, for Edit (back to the builder) and image lookup. */
export function dealIdOfKey(key: string): string | null {
  if (!isDealKey(key)) return null
  const rest = key.slice('deal:'.length)
  const i = rest.indexOf(':')
  return i === -1 ? rest : rest.slice(0, i)
}

/** One unit template per slot, in slot order. */
export function unitsFromPicks(
  groups: { label: string }[],
  picks: Record<number, { item_id: string; selection: Pick<CartEntry, 'spicy_level' | 'removals' | 'additions' | 'extras' | 'notes'> }[]>,
): DealUnit[] {
  return groups.flatMap((g, gi) =>
    (picks[gi] ?? []).map((p) => ({
      item_id: p.item_id,
      slot: g.label,
      selection: {
        spicy_level: p.selection.spicy_level,
        removals: p.selection.removals,
        additions: p.selection.additions,
        extras: p.selection.extras,
        notes: p.selection.notes,
      },
    })),
  )
}

/** Adds a deal to the cart, merging into an identical one. */
export function addDealLine<E extends CartEntry>(cart: Record<string, E>, line: DealLine): Record<string, E> {
  const key = `deal:${line.id}:${JSON.stringify(line.units)}`
  const current = cart[key]
  return {
    ...cart,
    [key]: current
      ? { ...current, qty: current.qty + 1 }
      : ({ qty: 1, removals: [], additions: [], extras: [], deal: { id: line.id, name: line.name, price: line.price, units: line.units } } as unknown as E),
  }
}

/** Units a line represents: a deal line counts its whole deal, so the pill's count still adds up. */
export const lineUnits = (entry: CartEntry) => entry.qty * (entry.deal ? entry.deal.units.length : 1)

/** "Chicken Pieces x 4, Peri Peri Fries x 2": each item name once, in the order first picked. */
export function unitCounts(units: DealUnit[], items: Pick<MenuItem, 'id' | 'name'>[]): [string, number][] {
  const counts = new Map<string, number>()
  for (const u of units) {
    const name = items.find((i) => i.id === u.item_id)?.name ?? u.slot
    counts.set(name, (counts.get(name) ?? 0) + 1)
  }
  return [...counts]
}

/** Cart lines the checkout payload sends: one per deal unit, with that deal's image as the charge basis. */
export function checkoutLines(cart: Cart): { key: string; item_id: string; selection: CartEntry }[] {
  return Object.entries(cart)
    .filter(([, entry]) => entry.qty > 0)
    .flatMap(([key, entry]) =>
      entry.deal
        ? entry.deal.units.flatMap((u) =>
            Array.from({ length: entry.qty }, () => ({ key, item_id: u.item_id, selection: { ...entry, ...u.selection } })))
        : [{ key, item_id: itemIdOfKey(key), selection: entry }],
    )
}

/** The deal's price for this set of units, as the same matchDeals pass checkout runs. */
export function dealLinePrice(units: DealUnit[], deal: Deal, items: MenuItem[]): number {
  const list = units.reduce((s, u) => s + (items.find((i) => i.id === u.item_id)?.price ?? 0), 0)
  const lite = (i: MenuItem): MenuItemLite => ({ id: i.id, price: i.price, category: i.category, is_available: true })
  const { totalDiscount } = matchDeals(
    units.map((u) => ({ menu_item_id: u.item_id, quantity: 1 })),
    [deal],
    new Map(items.map((i) => [i.id, lite(i)])),
  )
  return Math.max(0, list - totalDiscount)
}
