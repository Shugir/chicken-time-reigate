// What a deal box in the cart costs, from the deal and the menu alone. The browser names a deal
// and what is in its box; it never sets the price. Pure, so it can be tested on its own.

import { inSlot, matchDeals, type Deal, type MenuItemLite } from '@/lib/deal-engine'
import { dealView, type PageDeal } from '@/lib/deal-page'

/** Why a basket's deals stop it being paid for, and which deals to remove. */
export interface DealProblem {
  error: string
  code: 'deal_unavailable' | 'deal_changed'
  deals: { deal_id: string; name: string }[]
}

export function dealProblem(code: DealProblem['code'], deals: DealProblem['deals']): DealProblem {
  const names = deals.map((d) => d.name).join(', ')
  const one = deals.length === 1
  const error = code === 'deal_unavailable'
    ? `${names} ${one ? 'is' : 'are'} no longer available. Remove ${one ? 'it' : 'them'} from your basket to continue.`
    : `${names} ${one ? 'has' : 'have'} changed since you added ${one ? 'it' : 'them'}. Remove ${one ? 'it' : 'them'} from your basket and add ${one ? 'it' : 'them'} again.`
  return { error, code, deals }
}

/** The deals named by the browser that are not on now, once each. Null when all of them are. */
export function unavailableDeals(
  named: { deal_id?: unknown; name?: unknown }[],
  isLive: (id: string) => boolean,
): DealProblem | null {
  const gone = new Map<string, string>()
  for (const { deal_id, name } of named) {
    const id = typeof deal_id === 'string' ? deal_id : ''
    if (isLive(id)) continue
    if (typeof name === 'string' && name.trim()) gone.set(id, name.trim().slice(0, 80))
    else if (!gone.has(id)) gone.set(id, 'A deal in your basket')
  }
  return gone.size === 0 ? null : dealProblem('deal_unavailable', [...gone].map(([deal_id, name]) => ({ deal_id, name })))
}

/** True when every left entry can have a right entry of its own. */
function eachHasOwn<L, R>(left: L[], right: R[], fits: (l: L, r: R) => boolean): boolean {
  const takenBy = new Map<number, number>()
  const place = (l: number, tried: Set<number>): boolean => right.some((r, i) => {
    if (tried.has(i) || !fits(left[l], r)) return false
    tried.add(i)
    const holder = takenBy.get(i)
    if (holder !== undefined && !place(holder, tried)) return false
    takenBy.set(i, l)
    return true
  })
  return left.every((_, l) => place(l, new Set()))
}

/** True when the items make one whole box: each in a slot, every slot between its min and max. */
function fillsBox(deal: Deal, units: MenuItemLite[]): boolean {
  // The same slots the deal page asks the customer to fill, for bundles and BOGOs alike.
  const slots = dealView(deal as unknown as PageDeal).config.groups.map((g) => ({ ...g, item_ids: g.item_ids ?? [] }))
  const places = (count: 'min_qty' | 'max_qty') =>
    slots.flatMap((s) => Array.from({ length: Math.min(s[count], units.length + 1) }, () => s))
  // A filling that seats every item and one that fills every minimum combine into one doing both.
  return eachHasOwn(units, places('max_qty'), (u, s) => inSlot(s, u))
    && eachHasOwn(places('min_qty'), units, (s, u) => inSlot(s, u))
}

export const samePrice = (a: unknown, b: number) => Math.abs(Number(a) - b) <= 0.01
const round2 = (n: number) => Math.round(n * 100) / 100

/**
 * One cart line of a deal: the price of one box, how many boxes, and what the line saves on the menu prices.
 * The line can hold several identical boxes, so the count is the one whose boxes are whole and,
 * where the cart says what a box cost, cost that. Null when there is none: the items do not make
 * this deal, or its price is not what the customer was shown.
 */
export function priceDealLine(
  deal: Deal,
  rows: { menu_item_id?: string; quantity: number; totalPrice: number }[],
  menuItemsById: Map<string, MenuItemLite>,
  shownPrices: unknown[],
): { price: number; saving: number; boxes: number } | null {
  if (deal.type !== 'bundle' && deal.type !== 'bogo') return null
  const lines = rows.map((r) => ({ ...r, item: menuItemsById.get(r.menu_item_id ?? '') }))
  const fewest = Math.min(...rows.map((r) => r.quantity))
  for (let boxes = 1; boxes <= fewest; boxes += 1) {
    if (rows.some((r) => r.quantity % boxes !== 0)) continue
    const units = lines.flatMap(({ item, quantity }) => (item ? Array.from({ length: quantity / boxes }, () => item) : []))
    try {
      if (!fillsBox(deal, units)) continue
    } catch (err) {
      console.error(`deal-box: deal ${deal.id} (${deal.name}) has a broken config`, err)
      return null
    }
    const saving = matchDeals(units.map((u) => ({ menu_item_id: u.id, quantity: 1 })), [deal], menuItemsById).totalDiscount
    const price = round2(rows.reduce((sum, r) => sum + r.totalPrice, 0) / boxes - saving)
    if (shownPrices.every((shown) => samePrice(shown, price))) return { price, saving: round2(saving * boxes), boxes }
  }
  return null
}
