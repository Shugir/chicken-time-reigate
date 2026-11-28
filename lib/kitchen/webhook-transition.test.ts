import { describe, it, expect } from 'vitest'
import {
  statusForPaidOrder,
  shouldApplyPaidTransition,
  paymentIntentIdOf,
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
    expect(shouldApplyPaidTransition(session({ payment_status: 'unpaid' }))).toBeNull()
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
