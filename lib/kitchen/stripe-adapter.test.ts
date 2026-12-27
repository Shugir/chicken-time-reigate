import { describe, it, expect, vi } from 'vitest'

/**
 * The adapter is the only place that talks to Stripe, so it is tested through a fake
 * client rather than the SDK. What matters here is the *shape* it asks Stripe for:
 * a manual-capture session reports `payment_status: 'unpaid'` while its intent is
 * `requires_capture`, so the intent status is the only evidence of authorisation.
 */
describe('retrieveCheckoutSession', () => {
  it('asks Stripe to expand payment_intent so its status is available', async () => {
    const retrieve = vi.fn().mockResolvedValue({
      id: 'cs_test_1',
      payment_status: 'unpaid',
      metadata: { orderId: 'o1' },
      payment_intent: { id: 'pi_1', status: 'requires_capture' },
    })

    vi.resetModules()
    vi.doMock('stripe', () => {
      class FakeStripe {
        static errors = { StripeInvalidRequestError: class extends Error {} }
        static webhooks = { generateTestHeaderString: () => '' }
        checkout = { sessions: { retrieve } }
        paymentIntents = {}
        refunds = {}
        coupons = {}
        balance = {}
      }
      return { default: FakeStripe }
    })
    process.env.STRIPE_SECRET_KEY = 'sk_test_fake'

    const { retrieveCheckoutSession } = await import('./stripe-adapter')
    const result = await retrieveCheckoutSession('cs_test_1')

    expect(retrieve).toHaveBeenCalledWith('cs_test_1', { expand: ['payment_intent'] })
    expect(result).toEqual({
      status: 'ok',
      session: {
        id: 'cs_test_1',
        payment_status: 'unpaid',
        metadata: { orderId: 'o1' },
        payment_intent: { id: 'pi_1', status: 'requires_capture' },
      },
    })
  })
})

describe('refunds', () => {
  it('are labelled for the webhook and read back with what the payment took', async () => {
    const create = vi.fn().mockResolvedValue({ id: 're_1', status: 'succeeded' })
    const retrieve = vi.fn().mockResolvedValue({
      id: 're_1', amount: 500, status: null, reason: null, created: 1_766_224_800, metadata: null,
      payment_intent: { id: 'pi_1', amount_received: 2300 },
    })
    vi.resetModules()
    vi.doMock('stripe', () => ({ default: class { refunds = { create, retrieve } } }))
    process.env.STRIPE_SECRET_KEY = 'sk_test_fake'
    const adapter = await import('./stripe-adapter')

    await adapter.createStripeRefund('pi_1', 500, 'key-1')
    expect(create).toHaveBeenLastCalledWith(
      { payment_intent: 'pi_1', amount: 500, metadata: { refund_key: 'key-1' } }, { idempotencyKey: 'manual-refund:key-1' })
    await adapter.livePaymentApi().refund('pi_1')
    expect(create).toHaveBeenLastCalledWith({ payment_intent: 'pi_1', metadata: { source: 'kitchen_reject' } })

    expect(await adapter.retrieveStripeRefund('re_1')).toEqual({
      id: 're_1', amountPence: 500, status: 'pending', reason: null, failureReason: null,
      createdAt: '2025-12-20T10:00:00.000Z', paymentIntentId: 'pi_1', receivedPence: 2300, metadata: {},
    })
    expect(retrieve).toHaveBeenCalledWith('re_1', { expand: ['payment_intent'] })
  })
})
