import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

// The voucher through the real POST /api/checkout and /api/vouchers/validate handlers.
type Row = Record<string, unknown>
const CODE = '000000000018', ALSO = '000000000026', THIRD = '000000000034', FOURTH = '000000000042'
let campaign: Row
/** The rules of the other codes, where a test gives them some. */
let others: Record<string, Row>
let held: Row | null
let deals: Row[]
let flashDeals: Row[]
let promoRow: Row
let order: Row | null
let ops: string[]
let reserveError: { code: string; details?: string } | null
let rewardError: string | null
let sessionFails: boolean
let session: Row | null
let coupon: Row | null
let blocked: boolean
let orderMode: string

vi.mock('stripe', () => ({
  default: class {
    coupons = { create: async (c: Row) => { coupon = c; return { id: 'coupon_1' } } }
    checkout = { sessions: {
      create: async (s: Row) => { if (sessionFails) throw new Error('stripe down'); session = s; return { id: 'cs_1', url: 'https://stripe.test' } },
      expire: async () => ({}),
    } }
  },
}))
vi.mock('@/lib/email', () => ({ sendOrderConfirmedEmail: vi.fn() }))
vi.mock('@/lib/pricing/price-booster-server', () => ({ loadActiveBooster: async () => null }))
vi.mock('@/lib/account/checkout-address-save', () => ({ saveCheckoutAddressSafely: async () => {} }))
vi.mock('@supabase/ssr', () => ({
  createServerClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'u1', email: 'a@b.test' } } }) } }),
}))
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from(table: string) {
      let op = 'select'
      let code = CODE
      const one = () => ({
        store_settings: { is_accepting_orders: true, business_hours: null, holidays: null, maintenance_mode: false, order_mode: orderMode },
        orders: { id: 'o1' },
        promotions: promoRow,
        profiles: { loyalty_points: 1000, current_tier_id: null },
        vouchers: {
          id: `v-${code}`, code, status: 'active', valid_from: '2020-01-01T00:00:00Z', expires_at: '2999-01-01T00:00:00Z', max_uses: 1, uses_count: 0,
          reserved_count: 0, assigned_user_id: null, skip_first_order_check: false, voucher_campaigns: { ...campaign, ...others[code] },
        },
      } as Record<string, Row>)[table] ?? null
      const many = () => ({
        menu_items: [{ id: 'item-1', name: 'Wings', is_available: true, sold_out_extras: null, price: 10, category: 'chicken', add_ons: [{ name: 'Cheese', price: 1 }] }],
        delivery_zones: [{ postcode_prefix: 'SW', delivery_fee: 3, free_delivery_threshold: null }],
        deals,
        promotions: flashDeals,
      } as Record<string, Row[]>)[table] ?? []
      const q: Record<string, unknown> = {}
      q.eq = (k: string, v: string) => { if (k === 'code') code = v; return q }
      for (const m of ['select', 'in', 'not', 'gte', 'is', 'order', 'limit']) q[m] = () => q
      for (const m of ['insert', 'update', 'delete']) {
        q[m] = (row: Row) => {
          op = m
          if (table === 'orders' && m === 'insert') order = row
          if (table === 'orders' && m === 'delete') ops.push('delete order')
          return q
        }
      }
      q.single = q.maybeSingle = async () => ({ data: one(), error: null })
      q.then = (resolve: (r: unknown) => unknown) => resolve({ data: op === 'select' ? many() : null, count: 0, error: null })
      return q
    },
    async rpc(fn: string, args: Row) {
      if (fn === 'ordering_suspended') return { data: false, error: null }
      ops.push(fn)
      if (fn === 'reserve_vouchers') { held = args; return { data: null, error: reserveError } }
      if (fn === 'begin_voucher_attempt') return { data: blocked ? null : 'attempt', error: null }
      const code = fn === 'redeem_reward' ? rewardError : null
      return { data: null, error: code ? { code } : null }
    },
  },
}))

import { POST as checkout } from '@/app/api/checkout/route'
import { POST as validate } from '@/app/api/vouchers/validate/route'
import { GET as autoApply } from '@/app/api/auto-apply/route'
import { GET as previewPromo } from '@/app/api/promotions/route'
import { POST as quoteDeals } from '@/app/api/deals/quote/route'
import { capFoodDiscounts, checkoutTotal } from '@/components/checkout/checkout-total'

const line = (over: Row = {}) => ({ menu_item_id: 'item-1', name: 'Wings', price: 10, quantity: 2, totalPrice: 20, extras: [], removals: [], ...over })
const body = (over: Row = {}) => ({
  items: [line()], postcode: 'SW1A 1AA', order_type: 'delivery', customer_phone: '07700 900123', voucher_code: CODE, ...over,
})
const request = (over: Row) => new NextRequest('http://x/', { method: 'POST', body: JSON.stringify(body(over)) })
const voucherOps = () => ops.filter((o) => !o.endsWith('_voucher_attempt'))

beforeEach(() => {
  campaign = {
    offer_type: 'fixed_cart', customer_title: '£5 OFF', customer_subtitle: null, discount_pence: 500, discount_percent: null,
    max_discount_pence: null, min_order_pence: 0, applicable_deal_ids: [], applicable_item_ids: [], free_item_id: null, order_channel: 'all',
    valid_days_of_week: [0, 1, 2, 3, 4, 5, 6], valid_time_start: null, valid_time_end: null, first_order_only: false, stackable: true, combines_with_codes: false,
  }
  promoRow = { id: 'r1', discount_type: 'flat', discount_value: 5, min_order_amount: 0, points_cost: 1, reward_config: {} }
  orderMode = 'both'
  others = {}; held = null
  deals = []; flashDeals = []; order = null; ops = []; reserveError = rewardError = null; sessionFails = blocked = false; session = coupon = null
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('POST /api/checkout with a voucher', () => {
  it('charges the discount, holds the voucher and closes the payment page inside the hold', async () => {
    expect((await checkout(request({}))).status).toBe(200)
    expect(order).toMatchObject({ total_amount: 18, discount_applied: 5, delivery_fee: 3, promo_code_used: '0000-0000-0018' })
    expect(coupon).toMatchObject({ amount_off: 500 })
    expect(voucherOps()).toEqual(['reserve_vouchers'])
    expect(session!.metadata).toMatchObject({ orderId: 'o1', voucher: CODE })
    const minutes = (session!.expires_at as number) / 60 - Date.now() / 60_000
    expect(minutes).toBeGreaterThan(30)
    expect(minutes).toBeLessThan(35)
  })

  it('takes a delivery voucher off the fee, not the food', async () => {
    campaign.offer_type = 'free_delivery'
    expect((await checkout(request({}))).status).toBe(200)
    expect(order).toMatchObject({ total_amount: 20, discount_applied: 0, delivery_fee: 0 })
    expect(coupon).toBeNull()
  })

  it('leaves an order without a voucher as it was', async () => {
    expect((await checkout(request({ voucher_code: undefined }))).status).toBe(200)
    expect(voucherOps()).toEqual([])
    expect(session).not.toHaveProperty('expires_at')
    expect(session!.metadata).not.toHaveProperty('voucher')
  })

  it('refuses a promo code or reward alongside it before creating an order', async () => {
    for (const [over, conflictsWith] of [[{ promo_code: 'SAVE5' }, 'promo_code'], [{ reward_promotion_id: 'r1' }, 'reward']] as const) {
      const res = await checkout(request(over))
      expect(res.status).toBe(422)
      expect(await res.json()).toMatchObject({ reason: 'not_stackable', conflictsWith })
    }
    expect(order).toBeNull()
  })

  it('needs a phone number, so a first-order offer cannot dodge its check', async () => {
    expect((await checkout(request({ customer_phone: '' }))).status).toBe(400)
    expect(order).toBeNull()
  })

  it('removes the order when someone else takes the voucher first', async () => {
    reserveError = { code: 'VC006' }
    const res = await checkout(request({}))
    expect(res.status).toBe(422)
    expect(await res.json()).toMatchObject({ valid: false, reason: 'in_use' })
    expect(ops).toContain('delete order')
    expect(session).toBeNull()
  })

  it('frees the voucher when the payment page cannot be created', async () => {
    sessionFails = true
    expect((await checkout(request({}))).status).toBe(500)
    expect(voucherOps()).toEqual(['reserve_vouchers', 'release_voucher'])
  })

  it('frees the voucher before removing an order whose reward failed', async () => {
    campaign.combines_with_codes = true; rewardError = 'LY006'
    expect((await checkout(request({ reward_promotion_id: 'r1' }))).status).toBeGreaterThanOrEqual(400)
    expect(voucherOps()).toEqual(['reserve_vouchers', 'redeem_reward', 'release_voucher', 'delete order'])
  })
})

describe('POST /api/checkout with several vouchers', () => {
  const several = (codes = [CODE, ALSO, THIRD], over: Row = {}) => ({ voucher_code: undefined, vouchers: codes.map((code) => ({ code, source: 'qr_scan' })), ...over })
  beforeEach(() => {
    others = { [ALSO]: { customer_title: '10% OFF', offer_type: 'percent_cart', discount_percent: 10 }, [THIRD]: { customer_title: 'Free delivery', offer_type: 'free_delivery' } }
  })

  it('previews each one, then charges and holds exactly that', async () => {
    const { vouchers } = await (await validate(request(several()))).json()
    expect(vouchers.map((v: Row) => [v.code, v.valid, v.discountPence, v.appliesTo])).toEqual([
      [CODE, true, 500, 'food'], [ALSO, true, 150, 'food'], [THIRD, true, 300, 'delivery'],
    ])
    expect((await checkout(request(several()))).status).toBe(200)
    // £20 of food less £5, less 10% of the £15 left, and £3 of delivery waived.
    expect(order).toMatchObject({ total_amount: 13.5, discount_applied: 6.5, delivery_fee: 0, promo_code_used: '0000-0000-0018, 0000-0000-0026, 0000-0000-0034' })
    expect(coupon).toMatchObject({ amount_off: 650 })
    expect(session!.metadata).toMatchObject({ voucher: `${CODE},${ALSO},${THIRD}` })
    expect(voucherOps()).toEqual(['reserve_vouchers'])
    expect(held!.p_vouchers).toEqual([[CODE, 500], [ALSO, 150], [THIRD, 300]].map(([code, discount_pence]) => ({ code, discount_pence, source: 'qr_scan' })))
  })

  it('never charges less than the delivery fee, however much they add up to', async () => {
    others = { [ALSO]: { discount_pence: 1500 } }; campaign.discount_pence = 1500
    expect((await checkout(request(several([CODE, ALSO])))).status).toBe(200)
    expect(order).toMatchObject({ total_amount: 3, discount_applied: 20 })
  })

  it('refuses the order, naming the voucher, when any of them cannot be used', async () => {
    others[ALSO].stackable = false
    const res = await checkout(request(several()))
    expect(res.status).toBe(422)
    expect(await res.json()).toMatchObject({ reason: 'not_stackable', conflictsWith: 'voucher', voucher_code: ALSO, error: 'This voucher cannot be combined with the other vouchers on this order.' })
    others = {}
    expect(await (await checkout(request(several([CODE, ALSO, THIRD, FOURTH])))).json()).toMatchObject({ reason: 'too_many_vouchers', voucher_code: FOURTH })
    expect([order, voucherOps()]).toEqual([null, []])
  })

  it('removes the order when one is taken in the meantime, and frees them all when Stripe fails', async () => {
    reserveError = { code: 'VC006', details: ALSO }
    expect(await (await checkout(request(several()))).json()).toMatchObject({ reason: 'in_use', voucher_code: ALSO })
    expect([ops.includes('delete order'), session]).toEqual([true, null])
    reserveError = null; sessionFails = true; ops = []
    expect((await checkout(request(several()))).status).toBe(500)
    expect(voucherOps()).toEqual(['reserve_vouchers', 'release_voucher'])
  })

  it('answers a preview code by code, so one refusal does not hide the rest', async () => {
    others[ALSO].min_order_pence = 9000
    const res = await validate(request(several([ALSO, CODE])))
    expect(res.status).toBe(200)
    expect((await res.json()).vouchers).toMatchObject([{ code: ALSO, valid: false, reason: 'min_spend' }, { code: CODE, valid: true, discountPence: 500 }])
  })
})

describe('chosen deals and items at checkout', () => {
  // Two £10 Wings sold as one £15 box, next to two £10 Wings bought on their own.
  const box = line({ deal_id: 'd1', deal_line: 'l1', deal_instance: 1 })
  const basket = { items: [box, line()], deals: [{ deal_id: 'd1', name: 'Deal 01', price: 15, qty: 1 }] }
  const looseOnly = { items: [line()], deals: [] }
  beforeEach(() => {
    deals = [{
      id: 'd1', type: 'bundle', name: 'Deal 01', is_active: true, available_from: null, available_until: null,
      config: { groups: [{ label: 'Wings', min_qty: 2, max_qty: 2, item_ids: ['item-1'] }], price: 15, price_type: 'fixed' },
    }]
  })

  it.each([
    ['20% off selected deals', { offer_type: 'percent_cart', discount_percent: 20, applicable_deal_ids: ['d1'] }, 3, 3],
    ['£3 off selected items', { discount_pence: 300, applicable_item_ids: ['item-1'] }, 3, 3],
    ['£ off one deal', { offer_type: 'deal_fixed', discount_pence: 400, applicable_deal_ids: ['d1'] }, 4, 3],
    ['% off one item', { offer_type: 'deal_percent', discount_percent: 50, applicable_item_ids: ['item-1'] }, 5, 3],
    ['a free item from a list', { offer_type: 'free_item', free_item_id: 'item-9', applicable_item_ids: ['item-9', 'item-1'] }, 10, 3],
    ['free delivery on selected deals', { offer_type: 'free_delivery', applicable_deal_ids: ['d1'] }, 0, 0],
  ])('%s: previewed, charged, and refused without them', async (_name, rules, off, fee) => {
    Object.assign(campaign, rules)
    expect((await validate(request(basket))).status).toBe(200)
    expect((await checkout(request(basket))).status).toBe(200)
    expect(order).toMatchObject({ total_amount: 35 - off + fee, delivery_fee: fee })

    // The same offer aimed at things this basket does not have.
    order = null
    Object.assign(campaign, { applicable_deal_ids: campaign.applicable_deal_ids && (campaign.applicable_deal_ids as string[]).map(() => 'd9'), applicable_item_ids: (campaign.applicable_item_ids as string[]).map(() => 'item-9') })
    for (const route of [validate, checkout]) {
      const res = await route(request(looseOnly))
      expect(res.status).toBe(422)
      expect((await res.json()).reason).toMatch(/^missing_/)
    }
    expect(order).toBeNull()
  })
})

describe('POST /api/vouchers/validate', () => {
  it('previews what checkout would charge, and holds nothing', async () => {
    const res = await validate(request({}))
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ valid: true, discountPence: 500, appliesTo: 'food', title: '£5 OFF' })
    expect(voucherOps()).toEqual([])
  })

  it('returns the exact shortfall', async () => {
    campaign.min_order_pence = 2350
    const res = await validate(request({}))
    expect(res.status).toBe(422)
    expect(await res.json()).toMatchObject({ valid: false, reason: 'min_spend', shortfallPence: 350, error: 'Add £3.50 more to unlock £5 off.' })
  })

  it('judges the scheduled time, not the time of asking', async () => {
    // 13:00 GMT on a Wednesday is inside; 18:00 is outside.
    Object.assign(campaign, { valid_days_of_week: [3], valid_time_start: '12:00:00', valid_time_end: '17:00:00' })
    expect((await validate(request({ scheduled_for: '2027-01-13T13:00:00Z' }))).status).toBe(200)
    expect(await (await validate(request({ scheduled_for: '2027-01-13T18:00:00Z' }))).json()).toMatchObject({ reason: 'outside_window' })
  })

  it('takes a deal voucher off the price the database gives the box, and refuses any other price', async () => {
    // Two £10 Wings sold as one £15 box.
    const config = { groups: [{ label: 'Wings', min_qty: 2, max_qty: 2, item_ids: ['item-1'] }], price: 15, price_type: 'fixed' }
    deals = [{ id: 'd1', type: 'bundle', name: 'Deal 01', config, is_active: true, available_from: null, available_until: null }]
    Object.assign(campaign, { offer_type: 'deal_percent', applicable_deal_ids: ['d1'], discount_pence: null, discount_percent: 50 })
    const items = [line({ deal_id: 'd1', deal_line: 'l1', deal_instance: 1 })]
    const ask = (price: number) => validate(request({ items, deals: [{ deal_id: 'd1', name: 'Deal 01', price, qty: 1 }] }))
    expect(await (await ask(15)).json()).toMatchObject({ valid: true, discountPence: 750 })
    const refused = await ask(999)
    expect(refused.status).toBe(409)
    expect(await refused.json()).toMatchObject({ code: 'deal_changed' })
  })

  it('answers 429 with Retry-After once blocked', async () => {
    blocked = true
    const res = await validate(request({}))
    expect(res.status).toBe(429)
    expect(res.headers.get('Retry-After')).toBe('600')
    expect(await res.json()).toMatchObject({ reason: 'rate_limited' })
  })

  it('rejects a bad body', async () => {
    expect((await validate(new NextRequest('http://x/', { method: 'POST', body: 'nope' }))).status).toBe(400)
    expect((await validate(request({ items: [] }))).status).toBe(400)
    expect((await validate(request({ scheduled_for: 'soon' }))).status).toBe(400)
  })
})

describe('POST /api/checkout with a flash deal', () => {
  const flash = (over: Row = {}) => ({
    code: 'FLASH10', discount_type: 'percentage', discount_value: 10, min_order_amount: 0, start_date: null, end_date: null, ...over,
  })
  /** What the card is asked for: the lines on the payment page less the coupon. */
  const charged = () => {
    const lines = session!.line_items as { quantity: number; price_data: { unit_amount: number } }[]
    return (lines.reduce((sum, l) => sum + l.quantity * l.price_data.unit_amount, 0) - Number(coupon?.amount_off ?? 0)) / 100
  }

  it('charges and stores the discounted total', async () => {
    flashDeals = [flash()]
    expect((await checkout(request({ voucher_code: undefined }))).status).toBe(200)
    expect(order).toMatchObject({ total_amount: 21, discount_applied: 2, promo_code_used: 'FLASH10' })
    expect(charged()).toBe(21)
  })

  it('shows the total it charges, across kinds, windows and minimum orders', async () => {
    const past = '2020-01-01T00:00:00Z', future = '2999-01-01T00:00:00Z'
    for (const [rows, off] of [
      [[], 0],
      [[flash()], 2],
      [[flash({ discount_value: 33.33 })], 6.67],
      [[flash({ discount_type: 'flat', discount_value: 50 })], 20],
      [[flash({ min_order_amount: 20 })], 2],
      [[flash({ min_order_amount: 20.01 })], 0],
      [[flash({ end_date: past })], 0],
      [[flash({ start_date: future })], 0],
      // The most money off wins, not the biggest number, and one out of reach hides nothing.
      [[flash(), flash({ discount_type: 'flat', discount_value: 8 })], 8],
      [[flash({ discount_value: 50, min_order_amount: 100 }), flash()], 2],
    ] as [Row[], number][]) {
      flashDeals = rows; coupon = null
      const { promo } = await (await autoApply(new NextRequest('http://x/api/auto-apply?subtotal=20.00'))).json()
      const shown = checkoutTotal({
        displaySubtotal: 20, dealsSaving: 0, promoDiscount: 0, autoDiscount: promo?.discount_amount ?? 0, rewardDiscount: 0, deliveryFee: 3,
      })
      expect(promo?.discount_amount ?? 0).toBe(off)
      expect((await checkout(request({ voucher_code: undefined }))).status).toBe(200)
      expect([order!.total_amount, charged()]).toEqual([shown, shown])
    }
  })

  it('ignores a flash deal the browser claims', async () => {
    expect((await checkout(request({ voucher_code: undefined, auto_promo_code: 'FLASH10', auto_discount: 15 }))).status).toBe(200)
    expect(order).toMatchObject({ total_amount: 23, discount_applied: 0 })
  })

  it('drops the flash deal when a reward is used', async () => {
    flashDeals = [flash()]
    await checkout(request({ voucher_code: undefined, reward_promotion_id: 'r1' }))
    expect(order).toMatchObject({ total_amount: 18, discount_applied: 0 })
  })

  it('combines with a promo code and with a voucher, previewed and shown as charged', async () => {
    campaign.combines_with_codes = true
    for (const [flashPercent, promo, voucher, total] of [
      [10, 5, 0, 16],
      [10, 0, 5, 16],
      [10, 5, 5, 11],
      // Together they can never take more than the food costs.
      [90, 0, 2, 3],
      [90, 5, 0, 3],
    ]) {
      flashDeals = [flash({ discount_value: flashPercent })]; coupon = null
      const over = { voucher_code: voucher ? CODE : undefined, promo_code: promo ? 'SAVE5' : undefined }
      if (voucher) {
        expect(await (await validate(request(over))).json()).toMatchObject({ valid: true, discountPence: voucher * 100 })
      }
      const { promo: live } = await (await autoApply(new NextRequest('http://x/api/auto-apply?subtotal=20.00'))).json()
      const off = capFoodDiscounts({ food: 20, promo, flash: live.discount_amount, reward: 0, voucher: voucher ? 5 : 0 })
      const shown = checkoutTotal({
        displaySubtotal: 20, dealsSaving: 0, promoDiscount: promo, autoDiscount: off.flash, rewardDiscount: 0,
        voucherDiscount: off.voucher, deliveryFee: 3,
      })
      expect((await checkout(request(over))).status).toBe(200)
      expect([order!.total_amount, charged(), shown]).toEqual([total, total, total])
      expect(order!.discount_applied).toBe(23 - total)
    }
  })

  it('leaves nothing for a voucher once the flash deal covers the food, in preview and checkout', async () => {
    flashDeals = [flash({ discount_value: 100 })]
    for (const route of [validate, checkout]) {
      const res = await route(request({}))
      expect(res.status).toBe(422)
      expect(await res.json()).toMatchObject({ reason: 'no_benefit' })
    }
  })
})

describe('POST /api/checkout on a meal-deal basket', () => {
  // Two £10 Wings: £20 on the menu, or one £12 box while the second is 80% off.
  const sellFor12 = () => { (deals[0].config as { get: Row }).get.discount = { percent: 80 } }
  const boxed = { items: [line({ deal_id: 'd1', deal_line: 'l1', deal_instance: 1 })], deals: [{ deal_id: 'd1', name: 'Deal 01', price: 12, qty: 1 }] }
  const tenPercent = { discount_type: 'percentage', discount_value: 10, min_order_amount: 0, start_date: null, end_date: null }

  beforeEach(() => {
    deals = [{
      id: 'd1', type: 'bogo', name: 'Deal 01', is_active: true, available_from: null, available_until: null,
      config: { buy: { item_ids: ['item-1'], qty: 1 }, get: { item_ids: ['item-1'], qty: 1, discount: 'free' } },
    }]
  })

  /** The page's own sum, from the previews it fetches for the food total it shows. */
  const shownFor = async (food: number, promoCode: string | undefined) => {
    const promoRes = promoCode ? await previewPromo(new NextRequest(`http://x/?code=${promoCode}&subtotal=${food.toFixed(2)}`)) : null
    const promo = promoRes?.ok ? (await promoRes.json()).discount_amount : 0
    const { promo: live } = await (await autoApply(new NextRequest(`http://x/?subtotal=${food.toFixed(2)}`))).json()
    const { flash } = capFoodDiscounts({ food, promo, flash: live?.discount_amount ?? 0, reward: 0, voucher: 0 })
    return checkoutTotal({ displaySubtotal: food, dealsSaving: 0, promoDiscount: promo, autoDiscount: flash, rewardDiscount: 0, deliveryFee: 3 })
  }

  it('charges paid extras in a box once, at that box\'s own price', async () => {
    // The deal sells two Wings for £10. One of these has £1 of cheese, so its box is £11.
    const cheesy = (over: Row = {}) => [
      line({ quantity: 1, totalPrice: 10, deal_id: 'd1', deal_line: 'l1', deal_price: 11, ...over }),
      line({ quantity: 1, price: 11, totalPrice: 11, extras: [{ category: 'add_ons', name: 'Cheese', price: 1, qty: 1 }], deal_id: 'd1', deal_line: 'l1', deal_price: 11, ...over }),
    ]
    const box = (price: number) => ({ deal_id: 'd1', name: 'Deal 01', price, qty: 1 })
    const plain = line({ deal_id: 'd1', deal_line: 'l2', deal_price: 10 })
    for (const [items, boxes, total] of [
      [cheesy(), [box(11)], 14],
      // A cart saved before rows carried their box's price.
      [cheesy({ deal_price: undefined }), [box(11)], 14],
      [[plain, ...cheesy()], [box(10), box(11)], 24],
      [[...cheesy(), plain], [box(11), box(10)], 24],
    ] as [Row[], Row[], number][]) {
      expect((await checkout(request({ voucher_code: undefined, items, deals: boxes }))).status).toBe(200)
      expect(order!.total_amount).toBe(total)
    }
  })

  it('takes a promo code and a flash deal off the deal price, as shown', async () => {
    sellFor12()
    for (const [promo, flash, total] of [
      [tenPercent, null, 13.8],
      [null, tenPercent, 13.8],
      [tenPercent, tenPercent, 12.6],
      // £12 of food does not meet a £15 minimum, whatever the menu prices add up to.
      [{ ...tenPercent, min_order_amount: 15 }, { ...tenPercent, min_order_amount: 15 }, 15],
    ] as [Row | null, Row | null, number][]) {
      promoRow = promo ?? {}; flashDeals = flash ? [{ code: 'FLASH10', ...flash }] : []
      const promo_code = promo ? 'SAVE10' : undefined
      expect((await checkout(request({ ...boxed, voucher_code: undefined, promo_code }))).status).toBe(200)
      expect([order!.total_amount, await shownFor(12, promo_code)]).toEqual([total, total])
    }
  })

  it('leaves a voucher the same food in preview and checkout', async () => {
    sellFor12()
    campaign.discount_pence = 5000
    flashDeals = [{ code: 'FLASH10', ...tenPercent }]
    expect(await (await validate(request(boxed))).json()).toMatchObject({ valid: true, discountPence: 1080 })
    expect((await checkout(request(boxed))).status).toBe(200)
    expect(order).toMatchObject({ total_amount: 3, discount_applied: 12 })
  })

  describe('with a deal the browser changed', () => {
    const LIVE = 'd1'
    const box = (over: Row = {}) => line({ deal_id: LIVE, deal_line: 'l1', deal_instance: 1, deal_price: 10, ...over })
    const named = (over: Row = {}) => ({ deal_id: LIVE, name: 'Deal 01', price: 10, qty: 1, ...over })
    const send = (items: Row[], sent: Row[]) => checkout(request({ voucher_code: undefined, items, deals: sent }))
    const refuses = async (items: Row[], sent: Row[], code: string, deal: Row) => {
      const res = await send(items, sent)
      expect(res.status).toBe(409)
      expect(await res.json()).toMatchObject({ code, deals: [deal] })
      expect(order).toBeNull()
      expect(session).toBeNull()
    }

    it('charges an untouched box, and two of it, at the database price', async () => {
      expect((await send([box()], [named()])).status).toBe(200)
      expect(order).toMatchObject({ total_amount: 13, applied_deals: [{ deal_id: LIVE, name: 'Deal 01', boxes: 1, paid: 10 }] })
      expect((await send([box({ quantity: 4, totalPrice: 40 })], [named({ qty: 2 })])).status).toBe(200)
      expect(order).toMatchObject({ total_amount: 23, applied_deals: [{ savings: 0, boxes: 2, paid: 20 }] })
    })

    it('refuses a made-up deal, however it is sent', async () => {
      const fake = '00000000-0000-0000-0000-000000000000'
      const row = box({ deal_id: fake, deal_price: 1 })
      const deal = { deal_id: fake, name: 'Mega Box' }
      await refuses([row], [{ ...deal, price: 1, qty: 1 }], 'deal_unavailable', deal)
      // Named on the rows only, or in the deal list only.
      await refuses([row], [], 'deal_unavailable', { deal_id: fake })
      await refuses([line()], [{ ...deal, price: 1, qty: 1 }], 'deal_unavailable', deal)
      // Hidden beside a real box, or with no id at all.
      await refuses([box(), row], [named()], 'deal_unavailable', { deal_id: fake })
      await refuses([box({ deal_id: undefined, deal_price: 1 })], [], 'deal_unavailable', { deal_id: '' })
    })

    it('refuses a deal that is switched off, over or not started, naming it', async () => {
      const deal = { deal_id: LIVE, name: 'Deal 01' }
      for (const over of [
        { is_active: false }, { available_until: '2020-01-01T00:00:00Z' }, { available_from: '2999-01-01T00:00:00Z' },
      ]) {
        deals = [{ ...deals[0], is_active: true, available_from: null, available_until: null, ...over }]
        const res = await send([box()], [named()])
        expect(res.status).toBe(409)
        expect(await res.json()).toEqual({
          code: 'deal_unavailable', deals: [deal], error: 'Deal 01 is no longer available. Remove it from your basket to continue.',
        })
        expect(order).toBeNull()
      }
    })

    it('refuses any other price for a live deal', async () => {
      const deal = { deal_id: LIVE, name: 'Deal 01' }
      for (const price of [1, 9.98, 20, -5]) {
        await refuses([box({ deal_price: price })], [named({ price })], 'deal_changed', deal)
        await refuses([box({ deal_price: undefined })], [named({ price })], 'deal_changed', deal)
        await refuses([box()], [named({ price })], 'deal_changed', deal)
        await refuses([box({ deal_price: price })], [], 'deal_changed', deal)
      }
    })

    it('refuses items, or a number of items, the live deal does not hold', async () => {
      const deal = { deal_id: LIVE, name: 'Deal 01' }
      for (const quantity of [1, 3]) {
        await refuses([box({ quantity, totalPrice: quantity * 10 })], [named()], 'deal_changed', deal)
      }
      ;(deals[0].config as { get: Row }).get.item_ids = ['item-2']
      await refuses([box()], [named()], 'deal_changed', deal)
    })

    it('refuses a box that keeps a paid extra but not its charge', async () => {
      const deal = { deal_id: LIVE, name: 'Deal 01' }
      const cheese = [{ category: 'add_ons', name: 'Cheese', price: 0, qty: 1 }]
      const plain = box({ quantity: 1, totalPrice: 10 })
      // The row still says £10: the menu price check answers.
      const res = await send([plain, box({ quantity: 1, totalPrice: 10, extras: cheese })], [named()])
      expect(res.status).toBe(400)
      expect(order).toBeNull()
      // The row is right but the box price leaves the extra out.
      await refuses([plain, box({ quantity: 1, price: 11, totalPrice: 11, extras: cheese })], [named()], 'deal_changed', deal)
    })
  })

  describe('found from loose items', () => {
    const quote = async (over: Row = {}) => (await quoteDeals(new NextRequest('http://x/', {
      method: 'POST', body: JSON.stringify({ items: [{ menu_item_id: 'item-1', quantity: 2 }], pins: [], match_loose: true, ...over }),
    }))).json()

    it('shows the saving checkout takes off, and prices codes and flash deals after it', async () => {
      for (const [promo, flash, total] of [
        [null, null, 13],
        [tenPercent, null, 12],
        [null, tenPercent, 12],
        [{ ...tenPercent, min_order_amount: 15 }, null, 13],
      ] as [Row | null, Row | null, number][]) {
        promoRow = promo ?? {}; flashDeals = flash ? [{ code: 'FLASH10', ...flash }] : []
        const promo_code = promo ? 'SAVE10' : undefined
        const { applied, totalDiscount } = await quote()
        expect(applied).toEqual([expect.objectContaining({ name: 'Deal 01', savings: 10 })])
        expect((await checkout(request({ voucher_code: undefined, promo_code }))).status).toBe(200)
        expect([order!.total_amount, await shownFor(20 - totalDiscount, promo_code)]).toEqual([total, total])
      }
    })

    it('previews a voucher on the food left, and Stripe charges the total shown', async () => {
      const { totalDiscount } = await quote()
      const preview = await (await validate(request({}))).json()
      expect((await checkout(request({}))).status).toBe(200)
      const lines = session!.line_items as { quantity: number; price_data: { unit_amount: number } }[]
      const stripePence = lines.reduce((sum, l) => sum + l.quantity * l.price_data.unit_amount, 0) - (coupon!.amount_off as number)
      const shown = 20 - totalDiscount - preview.discountPence / 100 + 3
      // £20 of food, £10 off with the deal, £5 off with the voucher, £3 delivery.
      expect([shown, order!.total_amount, stripePence]).toEqual([8, 8, 800])
    })

    it('shows nothing for a deal checkout would not apply', async () => {
      deals[0].available_until = '2020-01-01T00:00:00Z'
      expect(await quote()).toMatchObject({ applied: [], totalDiscount: 0 })
      expect((await checkout(request({ voucher_code: undefined }))).status).toBe(200)
      expect(order).toMatchObject({ total_amount: 23 })
    })

    it('leaves a cart with deal boxes to the prices of its boxes', async () => {
      expect(await quote({ match_loose: false })).toMatchObject({ applied: [], totalDiscount: 0 })
      expect(await quote({ pins: [{ item_ids: ['item-1', 'item-1'], price: 12 }] })).toMatchObject({ applied: [], totalDiscount: 8 })
    })

    it('says before payment which deals in the basket have gone', async () => {
      const inBasket = { match_loose: false, deals: [{ deal_id: 'd1', name: 'Deal 01' }, { deal_id: 'gone', name: 'Old Box' }] }
      expect(await quote(inBasket)).toMatchObject({
        problem: { code: 'deal_unavailable', deals: [{ deal_id: 'gone', name: 'Old Box' }] },
      })
      expect(await quote({ ...inBasket, deals: [inBasket.deals[0]] })).toMatchObject({ problem: null })
    })
  })
})

describe('POST /api/vouchers/validate and the order mode', () => {
  it.each([
    ['both', 'delivery', 200], ['both', 'pickup', 200],
    ['delivery_only', 'delivery', 200], ['delivery_only', 'pickup', 400],
    ['collection_only', 'delivery', 400], ['collection_only', 'pickup', 200],
    ['disabled', 'delivery', 400], ['disabled', 'pickup', 400],
  ])('%s with %s answers %i', async (mode, order_type, status) => {
    orderMode = mode
    const res = await validate(request({ order_type }))
    expect(res.status).toBe(status)
    if (status === 400) {
      expect(await res.json()).toMatchObject({ code: 'order_mode' })
      // Not counted as a wrong code.
      expect(ops).toEqual([])
    }
  })
})
