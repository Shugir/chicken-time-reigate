// What `checkout.session.completed` means for an order. Extracted from the route
// so the hosted-session payload shape is testable without a Stripe signature.

import { INCOMING_STATUS, ACCEPTED_STATUS } from './accept'

export interface PaidSession {
  payment_status: string | null
  payment_intent: unknown
  metadata: Record<string, string> | null | undefined
}

/**
 * Manual capture means the session completes on *authorisation*: the card holds
 * the money but nothing has been taken, so the order waits for the shop.
 * Auto capture completes as paid, which is the existing straight-to-kitchen path.
 */
export function statusForPaidOrder(paymentStatus: string): typeof INCOMING_STATUS | typeof ACCEPTED_STATUS {
  return paymentStatus === 'paid' ? ACCEPTED_STATUS : INCOMING_STATUS
}

/**
 * The order this session belongs to, or null when there is nothing to apply.
 * `no_payment_required` is a genuinely completed session (fully discounted
 * order), so it counts; only `unpaid` means the customer has not finished.
 */
export function shouldApplyPaidTransition(session: PaidSession): string | null {
  const orderId = session.metadata?.orderId
  if (!orderId) return null
  if (session.payment_status !== 'paid' && session.payment_status !== 'no_payment_required') return null
  return orderId
}

/** PaymentIntent ids arrive expanded or as a bare string depending on Stripe's version. */
export function paymentIntentIdOf(session: PaidSession): string | null {
  const raw = session.payment_intent
  if (typeof raw === 'string') return raw
  if (raw && typeof raw === 'object' && 'id' in raw && typeof (raw as { id: unknown }).id === 'string') {
    return (raw as { id: string }).id
  }
  return null
}
