import { beforeEach, describe, expect, it, vi } from 'vitest'

type Row = Record<string, unknown>
let voucher: Row | null
let campaign: Row
let holds: Row[]
let paidOrders = 0
let attemptsLeft = 5
let cleared = 0
let reserveErrors: (string | null)[]
const rpcCalls: { fn: string; args: Row }[] = []

vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from(table: string) {
      const q: Record<string, unknown> = {}
      for (const m of ['select', 'eq', 'gte', 'not', 'in']) q[m] = () => q
      q.maybeSingle = async () => ({ data: voucher && { ...voucher, voucher_campaigns: campaign }, error: null })
      q.then = (resolve: (r: unknown) => unknown) => resolve(
        table === 'orders' ? { count: paidOrders, error: null }
          : { data: table === 'voucher_redemptions' ? holds : [{ id: 'd1', name: 'Deal 01' }], error: null })
      return q
    },
    async rpc(fn: string, args: Row) {
      rpcCalls.push({ fn, args })
      if (fn === 'begin_voucher_attempt') return { data: attemptsLeft-- > 0 ? 'attempt' : null, error: null }
      if (fn === 'clear_voucher_attempt') { attemptsLeft++; cleared++ }
      if (fn === 'reserve_voucher') {
        const code = reserveErrors.shift()
        return { data: null, error: code ? { code } : null }
      }
      return { data: null, error: null }
    },
  },
}))

import { holdVoucher, quoteVoucher, voucherAttemptKeys, VOUCHER_HOLD_MINUTES, VOUCHER_SESSION_MINUTES, type VoucherQuoteInput } from './checkout'

const CODE = '000000000018'
const quote = (over: Partial<VoucherQuoteInput> = {}) => quoteVoucher({
  code: CODE, userId: 'u1', phoneKey: '+447700900123', headers: new Headers({ 'x-real-ip': '1.2.3.4' }),
  basket: { subtotalPence: 2000, deliveryFeePence: 299, orderType: 'delivery', deals: [], items: [] },
  fulfilmentAt: new Date(), ...over,
})
const refusal = async (over: Partial<VoucherQuoteInput> = {}) => {
  const result = await quote(over)
  return result.ok ? null : result.refusal
}

beforeEach(() => {
  voucher = {
    id: 'v1', code: CODE, status: 'active', valid_from: '2020-01-01T00:00:00Z', expires_at: '2999-01-01T00:00:00Z',
    max_uses: 1, uses_count: 0, reserved_count: 0, assigned_user_id: null, skip_first_order_check: false,
  }
  campaign = {
    offer_type: 'fixed_cart', customer_title: '£5 OFF', customer_subtitle: null, discount_pence: 500, discount_percent: null,
    max_discount_pence: null, min_order_pence: 0, applicable_deal_ids: [], free_item_id: null, order_channel: 'all',
    valid_days_of_week: [0, 1, 2, 3, 4, 5, 6], valid_time_start: null, valid_time_end: null, first_order_only: false, stackable: false,
  }
  holds = []; paidOrders = 0; attemptsLeft = 5; cleared = 0; reserveErrors = []; rpcCalls.length = 0
})

describe('stacking', () => {
  it('combines with a meal deal, on the total after the deal saving', async () => {
    const basket = { subtotalPence: 1500, deliveryFeePence: 0, orderType: 'delivery' as const, deals: [{ dealId: 'd1', pence: 1500 }], items: [] }
    expect(await quote({ basket })).toMatchObject({ ok: true, quote: { discountPence: 500, appliesTo: 'food' } })
  })

  it('refuses a promo code or a reward by default', async () => {
    expect(await refusal({ promoCode: 'SAVE5' })).toEqual({ reason: 'not_stackable', conflictsWith: 'promo_code' })
    expect(await refusal({ rewardId: 'r1' })).toEqual({ reason: 'not_stackable', conflictsWith: 'reward' })
  })

  it('allows both when stackable, never taking the food below zero', async () => {
    campaign.stackable = true
    expect(await quote({ promoCode: 'SAVE5', rewardId: 'r1', otherDiscountPence: 1700 })).toMatchObject({ ok: true, quote: { discountPence: 300 } })
    expect(await refusal({ promoCode: 'SAVE5', otherDiscountPence: 2000 })).toEqual({ reason: 'no_benefit' })
  })
})

describe('fulfilment time', () => {
  it('judges a scheduled order by when the food is wanted, on the UK clock', async () => {
    Object.assign(campaign, { valid_days_of_week: [1, 2, 3, 4], valid_time_start: '12:00:00', valid_time_end: '17:00:00' })
    // Wednesday 1 July, British Summer Time: 11:00 UTC is 12:00 in the shop, 16:00 UTC is 17:00.
    expect((await quote({ fulfilmentAt: new Date('2026-07-01T11:00:00Z') })).ok).toBe(true)
    expect((await quote({ fulfilmentAt: new Date('2026-07-01T15:59:00Z') })).ok).toBe(true)
    expect(await refusal({ fulfilmentAt: new Date('2026-07-01T16:00:00Z') }))
      .toEqual({ reason: 'outside_window', days: [1, 2, 3, 4], startTime: '12:00', endTime: '17:00' })
  })
})

describe('actionable refusals', () => {
  it('gives the exact shortfall, the channel and the deal by name', async () => {
    campaign.min_order_pence = 2350
    expect(await refusal()).toEqual({ reason: 'min_spend', shortfallPence: 350, benefit: '£5 off' })
    Object.assign(campaign, { min_order_pence: 0, order_channel: 'pickup' })
    expect(await refusal()).toMatchObject({ reason: 'wrong_channel', requires: 'pickup' })
    Object.assign(campaign, { order_channel: 'all', offer_type: 'deal_fixed', applicable_deal_ids: ['d1'] })
    expect(await refusal()).toEqual({ reason: 'missing_deal', deals: [{ id: 'd1', name: 'Deal 01' }] })
  })

  it('asks for a postcode before pricing a delivery voucher', async () => {
    campaign.offer_type = 'free_delivery'
    const basket = { subtotalPence: 2000, deliveryFeePence: null, orderType: 'delivery' as const, deals: [], items: [] }
    expect(await refusal({ basket })).toEqual({ reason: 'needs_postcode' })
  })

  it('refuses a returning customer a first-order offer unless an admin overrode it', async () => {
    campaign.first_order_only = true; paidOrders = 1
    expect(await refusal()).toEqual({ reason: 'first_order_only' })
    voucher!.skip_first_order_check = true
    expect((await quote()).ok).toBe(true)
  })
})

describe('attempt limit', () => {
  it('counts unknown and other people\'s codes, then answers 429 material', async () => {
    voucher = null
    for (let i = 0; i < 5; i++) expect(await refusal()).toEqual({ reason: 'not_found' })
    expect(await refusal()).toEqual({ reason: 'rate_limited', retryAfterSeconds: 600 })
  })

  it('does not count typos or a genuine code that does not fit the basket yet', async () => {
    expect(await refusal({ code: '000000000019' })).toEqual({ reason: 'invalid_code' })
    expect(rpcCalls).toEqual([])
    campaign.min_order_pence = 9999
    for (let i = 0; i < 10; i++) expect(await refusal()).toMatchObject({ reason: 'min_spend' })
    expect(cleared).toBe(10)
  })

  it('limits by address and by account', () => {
    expect(voucherAttemptKeys('u1', new Headers({ 'x-forwarded-for': '9.9.9.9, 10.0.0.1' }))).toEqual(['ip:9.9.9.9', 'user:u1'])
    expect(voucherAttemptKeys(null, new Headers())).toEqual(['ip:unknown'])
  })
})

describe('double spend', () => {
  const input = () => ({
    code: CODE, orderId: 'o2', userId: 'u1', phoneKey: null, addressKey: null, discountPence: 500, subtotalPence: 2000,
    source: 'manual' as const, expireSession: vi.fn(async () => {}),
  })
  const hold = (over: Row = {}) => ({ order_id: 'o1', user_id: 'u1', phone_key: null, orders: { status: 'pending', stripe_session_id: 'cs_old' }, ...over })
  const released = () => rpcCalls.filter((c) => c.fn === 'release_voucher').map((c) => c.args.p_order_id)

  it('keeps the hold longer than the payment page, and the page over Stripe\'s minimum', () => {
    expect(VOUCHER_SESSION_MINUTES).toBeGreaterThan(30)
    expect(VOUCHER_HOLD_MINUTES).toBeGreaterThan(VOUCHER_SESSION_MINUTES)
  })

  it('refuses a code held by someone else, but previews one held by the same customer', async () => {
    voucher!.reserved_count = 1
    holds = [hold({ user_id: 'u2' })]
    expect(await refusal()).toEqual({ reason: 'in_use' })
    holds = [hold()]
    expect((await quote()).ok).toBe(true)
  })

  it('closes the customer\'s abandoned payment page before reusing the code', async () => {
    holds = [hold()]; reserveErrors = ['VC006', null]
    const args = input()
    expect(await holdVoucher(args)).toBeNull()
    expect(args.expireSession).toHaveBeenCalledWith('cs_old')
    expect(released()).toEqual(['o1'])
  })

  it('never frees a hold Stripe will not close, or one that is not theirs', async () => {
    holds = [hold()]; reserveErrors = ['VC006']
    expect(await holdVoucher({ ...input(), expireSession: async () => { throw new Error('already complete') } })).toEqual({ reason: 'in_use' })
    holds = [hold({ user_id: 'u2' })]; reserveErrors = ['VC006']
    const args = input()
    expect(await holdVoucher(args)).toEqual({ reason: 'in_use' })
    expect(args.expireSession).not.toHaveBeenCalled()
    expect(released()).toEqual([])
  })

  it('throws on a database fault instead of calling it a refusal', async () => {
    reserveErrors = ['57014']
    await expect(holdVoucher(input())).rejects.toMatchObject({ code: '57014' })
  })
})
