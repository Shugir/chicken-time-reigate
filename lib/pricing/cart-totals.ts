// The one deal-saving number, for every screen that shows it.
//
// `sum(constituent menu prices) - sum(deal prices)`. Because it is pure arithmetic on
// the line the customer built, the cart drawer earns the same figure the server charges
// for those boxes (pinnedCartDiscount prices the identical per-box breakdown), so the
// drawer, checkout and receipts can no longer disagree about what the deals saved.
//
// It is a saving on the deal contents only. Extras chosen inside a deal are priced at
// what they cost, so they are neither discounted nor counted as saving.

import type { CartEntry } from '@/components/Cart/types'
import { lineUnitPrice, type MenuItem } from '@/lib/menu-items'

const round2 = (n: number) => Math.round(n * 100) / 100

/** A cart line as far as a saving is concerned: the deal it holds and how many of it. */
export type DealBearing = {
  qty: number
  deal?: {
    price: number
    units: { item_id: string; selection?: { spicy_level?: string; extras?: CartEntry['extras'] } }[]
  }
}

/** What one deal line's contents are worth on the menu, extras included. */
export function dealMenuValue(entry: DealBearing, items: MenuItem[]): number {
  if (!entry.deal || entry.qty <= 0) return 0
  const perBox = entry.deal.units.reduce((sum, u) => {
    const item = items.find((i) => i.id === u.item_id)
    if (!item) return sum
    return sum + lineUnitPrice(item, { spicy_level: u.selection?.spicy_level, extras: u.selection?.extras ?? [] })
  }, 0)
  return perBox * entry.qty
}

/** One deal line's saving, never below zero: a deal priced above its contents saves nothing. */
export function dealSavingOf(entry: DealBearing, items: MenuItem[]): number {
  if (!entry.deal || entry.qty <= 0) return 0
  return round2(Math.max(0, dealMenuValue(entry, items) - entry.deal.price * entry.qty))
}

/** The whole cart's saving, across every deal line. Summed unrounded, rounded once. */
export function dealSaving(cart: Record<string, DealBearing>, items: MenuItem[]): number {
  const exact = Object.values(cart).reduce((sum, entry) => {
    if (!entry.deal || entry.qty <= 0) return sum
    return sum + Math.max(0, dealMenuValue(entry, items) - entry.deal.price * entry.qty)
  }, 0)
  return round2(exact)
}
