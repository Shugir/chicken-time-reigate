// What a voucher is worth on a given basket, or exactly why it does not apply. Pure and
// server-priced: callers pass amounts already recomputed from the database. Limits that
// can race (uses, expiry, first order) belong to the reserve_voucher function instead.

export type VoucherOfferType =
  | 'fixed_cart' | 'percent_cart' | 'deal_fixed' | 'deal_percent' | 'free_item' | 'free_delivery'

/** The rule columns of a voucher_campaigns row. */
export interface VoucherRules {
  offer_type: VoucherOfferType
  discount_pence: number | null
  /** numeric(5,2), which PostgREST may return as a string. */
  discount_percent: number | string | null
  max_discount_pence: number | null
  min_order_pence: number
  /**
   * The deals and menu items the offer is for. What they mean depends on the offer:
   * off the order, only these are discounted; off a deal, one of them is; free delivery, the
   * basket must hold one. Both empty means the whole order. For a free item, the items are the
   * choice of free ones, and any deals are what has to be bought to get it.
   */
  applicable_deal_ids: string[]
  applicable_item_ids: string[]
  /** The first of the free items. The only one on campaigns made before there could be several. */
  free_item_id: string | null
  order_channel: 'all' | 'delivery' | 'pickup'
  valid_days_of_week: number[]
  valid_time_start: string | null
  valid_time_end: string | null
}

export interface VoucherBasket {
  /** Food total after deal savings, before any voucher, delivery or other fee. */
  subtotalPence: number
  deliveryFeePence: number
  orderType: 'delivery' | 'pickup'
  /** One entry per deal line, at the price one box sells for. */
  deals: { dealId: string; pence: number; quantity?: number }[]
  /** Items bought on their own, not the contents of a deal. */
  items: { menuItemId: string; unitPence: number; quantity?: number }[]
}

/**
 * What is still there to discount. Each voucher on an order takes its share out, so the next
 * one is worked out on what is left and no box or item is given away twice.
 */
export interface VoucherRemainder {
  /** The most that can still come off the food. */
  foodPence: number
  /** What earlier vouchers took off the food. */
  takenPence: number
  feePence: number
  lines: { kind: 'deal' | 'item'; id: string; pence: number; quantity: number }[]
}

export const remainderOf = (basket: VoucherBasket, otherDiscountPence = 0): VoucherRemainder => ({
  foodPence: Math.max(0, basket.subtotalPence - otherDiscountPence), takenPence: 0, feePence: basket.deliveryFeePence,
  lines: [
    ...basket.deals.map((d) => ({ kind: 'deal' as const, id: d.dealId, pence: d.pence, quantity: d.quantity ?? 1 })),
    ...basket.items.map((i) => ({ kind: 'item' as const, id: i.menuItemId, pence: i.unitPence, quantity: i.quantity ?? 1 })),
  ],
})

export type VoucherResult =
  | { ok: true; discountPence: number; appliesTo: 'food' | 'delivery' }
  | { ok: false; reason: 'min_spend'; shortfallPence: number }
  | { ok: false; reason: 'wrong_channel'; requires: 'delivery' | 'pickup' }
  | { ok: false; reason: 'missing_deal'; dealIds: string[] }
  | { ok: false; reason: 'missing_item'; menuItemId: string }
  | { ok: false; reason: 'missing_choice'; dealIds: string[]; itemIds: string[] }
  | { ok: false; reason: 'outside_window' }
  | { ok: false; reason: 'no_benefit' }

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** Weekday and HH:MM on the shop's clock, whatever time zone the server runs in. */
function londonClock(at: Date): { day: number; time: string } {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(at)
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? ''
  return { day: WEEKDAYS.indexOf(get('weekday')), time: `${get('hour')}:${get('minute')}` }
}

/** End time is exclusive. A window that ends before it starts runs past midnight. */
export function isWithinVoucherWindow(
  rules: Pick<VoucherRules, 'valid_days_of_week' | 'valid_time_start' | 'valid_time_end'>,
  at: Date,
): boolean {
  const { day, time } = londonClock(at)
  const start = rules.valid_time_start?.slice(0, 5)
  const end = rules.valid_time_end?.slice(0, 5)
  if (!start || !end) return rules.valid_days_of_week.includes(day)
  if (start <= end) return rules.valid_days_of_week.includes(day) && time >= start && time < end
  // After midnight the window still belongs to the day it opened on.
  if (time >= start) return rules.valid_days_of_week.includes(day)
  return time < end && rules.valid_days_of_week.includes((day + 6) % 7)
}

/** Whole pence, computed in integers: 12.5% is 1250 hundredths of a percent. */
const percentOf = (pence: number, percent: number | string | null) =>
  Math.round((pence * Math.round(Number(percent ?? 0) * 100)) / 10_000)

type Line = VoucherRemainder['lines'][number]
const isTargeted = (rules: VoucherRules) => rules.applicable_deal_ids.length + rules.applicable_item_ids.length > 0
export const freeItemIds = (rules: Pick<VoucherRules, 'applicable_item_ids' | 'free_item_id'>) =>
  rules.applicable_item_ids.length > 0 ? rules.applicable_item_ids : rules.free_item_id ? [rules.free_item_id] : []

/**
 * The order vouchers are taken off in, whatever order they were entered in: offers on one box
 * or item, then on chosen things, then on the whole order, then delivery. Fixed amounts come
 * before percentages, so a percentage is of what is left to pay.
 */
export function voucherRank(rules: VoucherRules): number {
  const order: VoucherOfferType[] = ['free_item', 'deal_fixed', 'deal_percent', 'fixed_cart', 'percent_cart', 'free_delivery']
  const wholeOrder = (rules.offer_type === 'fixed_cart' || rules.offer_type === 'percent_cart') && !isTargeted(rules)
  return order.indexOf(rules.offer_type) + (wholeOrder ? 2 : 0) + (rules.offer_type === 'free_delivery' ? 2 : 0)
}

/** What to add to the basket, in the most direct words there are for it. */
function missing(dealIds: string[], itemIds: string[]): VoucherResult {
  if (itemIds.length === 0) return { ok: false, reason: 'missing_deal', dealIds }
  return { ok: false, reason: 'missing_choice', dealIds, itemIds }
}

/** Takes `amount` out of these lines, which are part of `left`, a whole unit at a time. */
function takeFrom(left: VoucherRemainder, lines: Line[], amount: number): void {
  for (const line of lines) {
    if (amount <= 0 || line.pence <= 0) continue
    const whole = Math.min(line.quantity, Math.floor(amount / line.pence))
    const part = whole < line.quantity ? Math.min(line.pence, amount - whole * line.pence) : 0
    amount -= whole * line.pence + part
    if (part > 0) left.lines.push({ ...line, pence: line.pence - part, quantity: 1 })
    line.quantity -= whole + (part > 0 ? 1 : 0)
  }
}

/**
 * `left` is what earlier vouchers on the same order have left to discount. A voucher that
 * applies takes its discount out of it; one that is refused leaves it alone.
 */
export function evaluateVoucher(
  rules: VoucherRules, basket: VoucherBasket, at: Date, left: VoucherRemainder = remainderOf(basket),
): VoucherResult {
  if (rules.order_channel !== 'all' && rules.order_channel !== basket.orderType) {
    return { ok: false, reason: 'wrong_channel', requires: rules.order_channel }
  }
  if (rules.offer_type === 'free_delivery' && basket.orderType !== 'delivery') {
    return { ok: false, reason: 'wrong_channel', requires: 'delivery' }
  }
  if (!isWithinVoucherWindow(rules, at)) return { ok: false, reason: 'outside_window' }

  const { applicable_deal_ids: dealIds, applicable_item_ids: itemIds, discount_percent: percent } = rules
  const hasDeal = basket.deals.some((d) => dealIds.includes(d.dealId))
  const inBasket = hasDeal || basket.items.some((i) => itemIds.includes(i.menuItemId))
  const targets = left.lines.filter((l) => l.quantity > 0 && l.pence > 0 && (l.kind === 'deal' ? dealIds : itemIds).includes(l.id))

  // What the offer is taken off: the food, chosen boxes and items, one of them, or the delivery fee.
  let basis = 0
  let raw = 0
  let from: Line[] = []
  switch (rules.offer_type) {
    case 'fixed_cart':
    case 'percent_cart':
      if (isTargeted(rules)) {
        if (!inBasket) return missing(dealIds, itemIds)
        from = targets
        basis = targets.reduce((sum, l) => sum + l.pence * l.quantity, 0)
      } else {
        basis = basket.subtotalPence - left.takenPence
      }
      raw = rules.offer_type === 'fixed_cart' ? (rules.discount_pence ?? 0) : percentOf(basis, percent)
      break
    case 'deal_fixed':
    case 'deal_percent':
      if (!inBasket) return missing(dealIds, itemIds)
      // One per voucher, the dearest, so the customer gets the best of what they qualify for.
      from = targets.sort((a, b) => b.pence - a.pence).slice(0, 1)
      basis = from[0]?.pence ?? 0
      raw = rules.offer_type === 'deal_fixed' ? (rules.discount_pence ?? 0) : percentOf(basis, percent)
      break
    case 'free_item': {
      if (dealIds.length > 0 && !hasDeal) return { ok: false, reason: 'missing_deal', dealIds }
      const free = freeItemIds(rules)
      from = left.lines.filter((l) => l.kind === 'item' && l.quantity > 0 && l.pence > 0 && free.includes(l.id))
        .sort((a, b) => a.pence - b.pence).slice(0, 1)
      if (from.length === 0) {
        return free.length > 1 ? missing([], free) : { ok: false, reason: 'missing_item', menuItemId: free[0] ?? '' }
      }
      basis = from[0].pence
      raw = basis
      break
    }
    case 'free_delivery':
      if (isTargeted(rules) && !inBasket) return missing(dealIds, itemIds)
      basis = left.feePence
      raw = basis
      break
  }

  // Checked after the deal or item, so "add Deal 01" is said before "spend £3 more".
  if (basket.subtotalPence < rules.min_order_pence) {
    return { ok: false, reason: 'min_spend', shortfallPence: rules.min_order_pence - basket.subtotalPence }
  }

  const appliesTo = rules.offer_type === 'free_delivery' ? 'delivery' : 'food'
  const ceiling = appliesTo === 'food' ? Math.min(basis, left.foodPence) : basis
  const discountPence = Math.max(0, Math.min(raw, rules.max_discount_pence ?? Infinity, ceiling))
  // Never use up a code for nothing, for example free delivery that is already free.
  if (discountPence === 0) return { ok: false, reason: 'no_benefit' }
  if (appliesTo === 'delivery') {
    left.feePence -= discountPence
  } else {
    left.foodPence -= discountPence
    left.takenPence += discountPence
    takeFrom(left, from, discountPence)
  }
  return { ok: true, discountPence, appliesTo }
}
