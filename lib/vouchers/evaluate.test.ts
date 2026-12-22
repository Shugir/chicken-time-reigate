import { describe, expect, it } from 'vitest'
import { evaluateVoucher, isWithinVoucherWindow, type VoucherBasket, type VoucherRules } from './evaluate'

const rules = (over: Partial<VoucherRules> = {}): VoucherRules => ({
  offer_type: 'fixed_cart', discount_pence: 500, discount_percent: null, max_discount_pence: null,
  min_order_pence: 0, applicable_deal_ids: [], free_item_id: null, order_channel: 'all',
  valid_days_of_week: [0, 1, 2, 3, 4, 5, 6], valid_time_start: null, valid_time_end: null, ...over,
})
const basket = (over: Partial<VoucherBasket> = {}): VoucherBasket => ({
  subtotalPence: 2000, deliveryFeePence: 299, orderType: 'delivery', deals: [], items: [], ...over,
})
const NOW = new Date('2026-12-22T13:00:00Z') // a Tuesday
const run = (r: Partial<VoucherRules>, b: Partial<VoucherBasket> = {}) => evaluateVoucher(rules(r), basket(b), NOW)
const food = (discountPence: number) => ({ ok: true, discountPence, appliesTo: 'food' })

describe('evaluateVoucher amounts', () => {
  it('takes a fixed amount off the basket, never more than the food costs', () => {
    expect(run({})).toEqual(food(500))
    expect(run({}, { subtotalPence: 350 })).toEqual(food(350))
  })

  it('takes a percentage, capped', () => {
    const percent = { offer_type: 'percent_cart', discount_pence: null, discount_percent: '15.00' } as const
    expect(run(percent)).toEqual(food(300))
    expect(run({ ...percent, max_discount_pence: 1000 }, { subtotalPence: 20_000 })).toEqual(food(1000))
  })

  it('rounds percentages to whole pence without float drift', () => {
    // 1.15 * 100 is 114.99999999999999 in floats.
    expect(run({ offer_type: 'percent_cart', discount_percent: 1.15 }, { subtotalPence: 10_000 })).toEqual(food(115))
    expect(run({ offer_type: 'percent_cart', discount_percent: 12.5 }, { subtotalPence: 1999 })).toEqual(food(250))
  })

  it('discounts one matching deal box, the dearest, and nothing else', () => {
    const deals = [{ dealId: 'd1', pence: 1200 }, { dealId: 'd1', pence: 1500 }, { dealId: 'd2', pence: 4000 }]
    expect(run({ offer_type: 'deal_percent', discount_percent: 20, applicable_deal_ids: ['d1'] }, { deals, subtotalPence: 6700 })).toEqual(food(300))
    expect(run({ offer_type: 'deal_fixed', discount_pence: 2000, applicable_deal_ids: ['d1'] }, { deals, subtotalPence: 6700 })).toEqual(food(1500))
  })

  it('makes the cheapest matching item free', () => {
    const items = [{ menuItemId: 'wings', unitPence: 650 }, { menuItemId: 'wings', unitPence: 500 }, { menuItemId: 'cola', unitPence: 150 }]
    expect(run({ offer_type: 'free_item', free_item_id: 'wings' }, { items })).toEqual(food(500))
  })

  it('waives delivery up to the cap, separately from the food', () => {
    expect(run({ offer_type: 'free_delivery' })).toEqual({ ok: true, discountPence: 299, appliesTo: 'delivery' })
    expect(run({ offer_type: 'free_delivery', max_discount_pence: 200 })).toEqual({ ok: true, discountPence: 200, appliesTo: 'delivery' })
  })
})

describe('evaluateVoucher refusals', () => {
  it('says how much more to spend, ignoring the delivery fee', () => {
    expect(run({ min_order_pence: 2000 }, { subtotalPence: 1650, deliveryFeePence: 500 }))
      .toEqual({ ok: false, reason: 'min_spend', shortfallPence: 350 })
    expect(run({ min_order_pence: 2000 })).toEqual(food(500))
  })

  it('names the channel, deal or item that is missing', () => {
    expect(run({ order_channel: 'pickup' })).toEqual({ ok: false, reason: 'wrong_channel', requires: 'pickup' })
    expect(run({ offer_type: 'free_delivery' }, { orderType: 'pickup' })).toEqual({ ok: false, reason: 'wrong_channel', requires: 'delivery' })
    expect(run({ offer_type: 'deal_fixed', applicable_deal_ids: ['d1'], min_order_pence: 9000 }))
      .toEqual({ ok: false, reason: 'missing_deal', dealIds: ['d1'] })
    expect(run({ offer_type: 'free_item', free_item_id: 'wings' })).toEqual({ ok: false, reason: 'missing_item', menuItemId: 'wings' })
  })

  it('will not spend a code that saves nothing', () => {
    expect(run({ offer_type: 'free_delivery' }, { deliveryFeePence: 0 })).toEqual({ ok: false, reason: 'no_benefit' })
  })
})

describe('isWithinVoucherWindow', () => {
  const window = (days: number[], start: string | null = null, end: string | null = null) =>
    ({ valid_days_of_week: days, valid_time_start: start, valid_time_end: end })

  it('uses the shop clock in summer time', () => {
    // 11:30 UTC on Wednesday 1 July is 12:30 in Reigate.
    const at = new Date('2026-07-01T11:30:00Z')
    expect(isWithinVoucherWindow(window([3], '12:00:00', '17:00:00'), at)).toBe(true)
    expect(isWithinVoucherWindow(window([4], '12:00:00', '17:00:00'), at)).toBe(false)
  })

  it('includes the start minute and excludes the end', () => {
    const offPeak = window([2], '12:00:00', '17:00:00')
    expect(isWithinVoucherWindow(offPeak, new Date('2026-12-22T12:00:00Z'))).toBe(true)
    expect(isWithinVoucherWindow(offPeak, new Date('2026-12-22T17:00:00Z'))).toBe(false)
  })

  it('runs past midnight on the day it opened', () => {
    const late = window([5], '22:00:00', '02:00:00') // Fridays
    expect(isWithinVoucherWindow(late, new Date('2026-12-25T23:00:00Z'))).toBe(true)
    expect(isWithinVoucherWindow(late, new Date('2026-12-26T01:00:00Z'))).toBe(true)
    expect(isWithinVoucherWindow(late, new Date('2026-12-26T23:00:00Z'))).toBe(false)
    expect(isWithinVoucherWindow(late, new Date('2026-12-25T01:00:00Z'))).toBe(false)
  })
})
