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
