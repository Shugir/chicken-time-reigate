import { describe, it, expect } from 'vitest'
import {
  statusForPaidOrder,
  shouldApplyPaidTransition,
  paymentIntentIdOf,
  applyPaidTransition,
  type PaidSession,
} from './webhook-transition'

function session(over: Partial<PaidSession> = {}): PaidSession {
  return {
    payment_status: 'paid',
    payment_intent: 'pi_test_123',
    metadata: { orderId: 'order-1' },
    ...over,
  }
}

describe('statusForPaidOrder', () => {
  it('sends an auto-captured (paid) order straight to the kitchen', () => {
    expect(statusForPaidOrder('paid')).toBe('preparing')
  })

  it('sends a fully discounted order straight to the kitchen too', () => {
    // `no_payment_required` is a completed session: there is nothing to capture.
    expect(statusForPaidOrder('no_payment_required')).toBe('preparing')
  })

  it('holds an authorised-but-uncaptured order for manual acceptance', () => {
    // With manual capture the session completes on authorisation: money is held,
    // not taken, so the kitchen must decide before anyone cooks.
    expect(statusForPaidOrder('unpaid')).toBe('pending_approval')
  })
})

describe('shouldApplyPaidTransition', () => {
  it('applies to the order id the session carries', () => {
    expect(shouldApplyPaidTransition(session())).toBe('order-1')
  })

  it('ignores a session with no order id', () => {
    expect(shouldApplyPaidTransition(session({ metadata: {} }))).toBeNull()
  })

  it('ignores a session that has not completed payment', () => {
    // Outside a keyless local dev, an unpaid session is a checkout the customer
    // abandoned — there is nothing to apply.
    expect(shouldApplyPaidTransition(session({ payment_status: 'unpaid' }))).toBeNull()
  })

  it('applies an unpaid session only in keyless local development', () => {
    // No Stripe key means no real Checkout Session to verify, so the local stub's
    // session is the only evidence of payment there is.
    expect(
      shouldApplyPaidTransition(session({ payment_status: 'unpaid' }), {
        nodeEnv: 'development',
        hasStripeKey: false,
      }),
    ).toBe('order-1')
  })

  it('verifies a real Stripe session normally even in local development', () => {
    // With a test key configured the session is real, so the usual rule stands.
    expect(
      shouldApplyPaidTransition(session({ payment_status: 'unpaid' }), {
        nodeEnv: 'development',
        hasStripeKey: true,
      }),
    ).toBeNull()
  })

  it('still processes a fully discounted session that needs no payment', () => {
    expect(shouldApplyPaidTransition(session({ payment_status: 'no_payment_required' }))).toBe('order-1')
  })
})

describe('paymentIntentIdOf', () => {
  it('reads a bare payment_intent id', () => {
    expect(paymentIntentIdOf(session())).toBe('pi_test_123')
  })

  it('reads an expanded PaymentIntent object', () => {
    expect(paymentIntentIdOf(session({ payment_intent: { id: 'pi_expanded' } }))).toBe('pi_expanded')
  })

  it('returns null when the session never created an intent', () => {
    expect(paymentIntentIdOf(session({ payment_intent: null }))).toBeNull()
  })
})

describe('applyPaidTransition', () => {
  it('writes the paid status and the payment intent in one update', async () => {
    const calls: Array<{ id: string; update: Record<string, unknown> }> = []
    const applied = await applyPaidTransition(session(), async (id, update) => {
      calls.push({ id, update })
      return { data: null }
    })

    expect(applied).toBe('order-1')
    expect(calls).toEqual([
      { id: 'order-1', update: { status: 'preparing', accepted_at: expect.any(String), stripe_payment_intent_id: 'pi_test_123' } },
    ])
  })

  it('writes the authorised-but-uncaptured status for a manual-capture session', async () => {
    let written: Record<string, unknown> | undefined
    await applyPaidTransition(
      session({ payment_status: 'unpaid', metadata: { orderId: 'order-2' } }),
      async (_id, update) => { written = update },
      { authorised: true },
    )
    expect(written).toEqual({ status: 'pending_approval', stripe_payment_intent_id: 'pi_test_123' })
  })

  it('does not write when the session belongs to no order', async () => {
    let touched = false
    const applied = await applyPaidTransition(session({ metadata: {} }), async () => { touched = true })
    expect(applied).toBeNull()
    expect(touched).toBe(false)
  })

  it('still applies a fully discounted order that needs no payment', async () => {
    let written: Record<string, unknown> | undefined
    await applyPaidTransition(
      session({ payment_status: 'no_payment_required', payment_intent: null }),
      async (_id, update) => { written = update },
    )
    expect(written).toEqual({ status: 'preparing', accepted_at: expect.any(String) })
  })
})
