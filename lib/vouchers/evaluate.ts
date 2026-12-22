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
  applicable_deal_ids: string[]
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
  /** One entry per deal box, at the price the box sells for. */
  deals: { dealId: string; pence: number }[]
  /** Items bought on their own, not the contents of a deal. */
  items: { menuItemId: string; unitPence: number }[]
}

export type VoucherResult =
  | { ok: true; discountPence: number; appliesTo: 'food' | 'delivery' }
  | { ok: false; reason: 'min_spend'; shortfallPence: number }
  | { ok: false; reason: 'wrong_channel'; requires: 'delivery' | 'pickup' }
  | { ok: false; reason: 'missing_deal'; dealIds: string[] }
  | { ok: false; reason: 'missing_item'; menuItemId: string }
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

export function evaluateVoucher(rules: VoucherRules, basket: VoucherBasket, at: Date): VoucherResult {
  if (rules.order_channel !== 'all' && rules.order_channel !== basket.orderType) {
    return { ok: false, reason: 'wrong_channel', requires: rules.order_channel }
  }
  if (rules.offer_type === 'free_delivery' && basket.orderType !== 'delivery') {
    return { ok: false, reason: 'wrong_channel', requires: 'delivery' }
  }
  if (!isWithinVoucherWindow(rules, at)) return { ok: false, reason: 'outside_window' }

  // What the offer is taken off: the food, one deal box, one item, or the delivery fee.
  let basis = basket.subtotalPence
  let raw = 0
  switch (rules.offer_type) {
    case 'fixed_cart':
      raw = rules.discount_pence ?? 0
      break
    case 'percent_cart':
      raw = percentOf(basis, rules.discount_percent)
      break
    case 'deal_fixed':
    case 'deal_percent': {
      const boxes = basket.deals.filter((d) => rules.applicable_deal_ids.includes(d.dealId))
      if (boxes.length === 0) return { ok: false, reason: 'missing_deal', dealIds: rules.applicable_deal_ids }
      // One box per voucher, the dearest, so the customer gets the best of what they qualify for.
      basis = Math.max(...boxes.map((d) => d.pence))
      raw = rules.offer_type === 'deal_fixed' ? (rules.discount_pence ?? 0) : percentOf(basis, rules.discount_percent)
      break
    }
    case 'free_item': {
      const matches = basket.items.filter((i) => i.menuItemId === rules.free_item_id)
      if (matches.length === 0) return { ok: false, reason: 'missing_item', menuItemId: rules.free_item_id ?? '' }
      basis = Math.min(...matches.map((i) => i.unitPence))
      raw = basis
      break
    }
    case 'free_delivery':
      basis = basket.deliveryFeePence
      raw = basis
      break
  }

  // Checked after the deal or item, so "add Deal 01" is said before "spend £3 more".
  if (basket.subtotalPence < rules.min_order_pence) {
    return { ok: false, reason: 'min_spend', shortfallPence: rules.min_order_pence - basket.subtotalPence }
  }

  const appliesTo = rules.offer_type === 'free_delivery' ? 'delivery' : 'food'
  const ceiling = appliesTo === 'food' ? Math.min(basis, basket.subtotalPence) : basis
  const discountPence = Math.max(0, Math.min(raw, rules.max_discount_pence ?? Infinity, ceiling))
  // Never use up a code for nothing, for example free delivery that is already free.
  if (discountPence === 0) return { ok: false, reason: 'no_benefit' }
  return { ok: true, discountPence, appliesTo }
}
