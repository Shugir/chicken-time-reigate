import { beforeEach, describe, expect, it, vi } from 'vitest'

// What each Stripe event does to a voucher. The database functions are covered by supabase/tests.
let event: { type: string; data: { object: unknown } }
let rpcError: unknown = null
const rpc = vi.fn(async () => ({ data: null, error: rpcError }))
const markPaid = vi.fn(async () => true)

vi.mock('next/headers', () => ({ headers: async () => new Headers({ 'stripe-signature': 'sig' }) }))
vi.mock('stripe', () => ({ default: class { webhooks = { constructEvent: () => event } } }))
vi.mock('@/lib/kitchen/stripe-adapter', () => ({
  retrieveCheckoutSession: async () => ({
    status: 'ok',
    session: { ...(event.data.object as object), payment_intent: { id: 'pi_1', status: 'requires_capture' } },
  }),
}))
vi.mock('@/lib/checkout/confirmation-email', () => ({ markPaid: (...a: unknown[]) => markPaid(...(a as [])) }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { rpc: (...a: unknown[]) => rpc(...(a as [])) } }))
let rewardReturned = true
const returnReward = vi.fn(async () => rewardReturned)
vi.mock('@/lib/loyalty/award', () => ({ returnReward: (...a: unknown[]) => returnReward(...(a as [])) }))

import { POST } from './route'

const send = (type: string, metadata: Record<string, string>) => {
  event = { type, data: { object: { id: 'cs_1', payment_status: 'unpaid', payment_intent: 'pi_1', metadata } } }
  return POST(new Request('http://x/api/webhook', { method: 'POST', body: '{}' }))
}
const withVoucher = { orderId: 'o1', voucher: '000000000018' }

beforeEach(() => { rewardReturned = true; returnReward.mockClear(); rpcError = null; rpc.mockClear(); markPaid.mockClear() })

describe('/api/webhook rewards', () => {
  it('returns the reward when the payment page expires unpaid', async () => {
    expect((await send('checkout.session.expired', { orderId: 'o1' })).status).toBe(200)
    expect(returnReward.mock.calls).toEqual([['o1']])
  })

  it('keeps it spent when checkout completes', async () => {
    await send('checkout.session.completed', { orderId: 'o1' })
    expect(returnReward).not.toHaveBeenCalled()
  })

  it('has Stripe try again when it could not be returned', async () => {
    rewardReturned = false
    expect((await send('checkout.session.expired', { orderId: 'o1' })).status).toBe(500)
  })
})

describe('/api/webhook vouchers', () => {
  it('spends the voucher when checkout completes, even while the card is only authorised', async () => {
    expect((await send('checkout.session.completed', withVoucher)).status).toBe(200)
    expect(markPaid).toHaveBeenCalledTimes(1)
    expect(rpc.mock.calls).toEqual([['commit_voucher', { p_order_id: 'o1', p_payment_intent_id: 'pi_1' }]])
  })

  it('frees the voucher when the session expires, without touching payment', async () => {
    expect((await send('checkout.session.expired', withVoucher)).status).toBe(200)
    expect(markPaid).not.toHaveBeenCalled()
    expect(rpc.mock.calls).toEqual([['release_voucher', { p_order_id: 'o1' }]])
  })

  it('never touches vouchers for an order without one', async () => {
    rpcError = { message: 'function does not exist' }
    for (const type of ['checkout.session.completed', 'checkout.session.expired']) {
      expect((await send(type, { orderId: 'o1' })).status).toBe(200)
    }
    expect(rpc).not.toHaveBeenCalled()
  })

  it('asks Stripe to retry when the voucher could not be settled', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    rpcError = { message: 'down' }
    expect((await send('checkout.session.completed', withVoucher)).status).toBe(500)
    expect((await send('checkout.session.expired', withVoucher)).status).toBe(500)
  })
})
