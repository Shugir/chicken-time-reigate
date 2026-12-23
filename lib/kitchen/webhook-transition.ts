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
 * `no_payment_required` is a fully discounted order: there is nothing to capture.
 */
export function statusForPaidOrder(paymentStatus: string): typeof INCOMING_STATUS | typeof ACCEPTED_STATUS {
  return paymentStatus === 'paid' || paymentStatus === 'no_payment_required' ? ACCEPTED_STATUS : INCOMING_STATUS
}

/** Where a local checkout runs without Stripe configured. */
export interface LocalDevFallback {
  nodeEnv: string | undefined
  hasStripeKey: boolean
}

/**
 * Development without a Stripe secret key cannot verify anything — there is no real
 * Checkout Session to retrieve — so the local stub's session is the only evidence of
 * payment that exists. This never applies once a key is configured: a real test-key
 * session is verified like any other.
 */
export function allowsUnpaidFallback(fallback: LocalDevFallback): boolean {
  return fallback.nodeEnv === 'development' && !fallback.hasStripeKey
}

/**
 * The order this session belongs to, or null when there is nothing to apply.
 * `no_payment_required` is a genuinely completed session (fully discounted
 * order), so it counts; only `unpaid` means the customer has not finished —
 * unless the keyless dev fallback applies.
 */
export function shouldApplyPaidTransition(
  session: PaidSession,
  fallback?: LocalDevFallback,
  authorised = false,
): string | null {
  const orderId = session.metadata?.orderId
  if (!orderId) return null
  const completed =
    session.payment_status === 'paid'
    || session.payment_status === 'no_payment_required'
    // A manual-capture authorisation leaves the session `unpaid` while holding money.
    || authorised
    || (fallback !== undefined && allowsUnpaidFallback(fallback))
  if (!completed) return null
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

/** The caller owns the query; this only needs the update to have been issued. */
export type StatusUpdater = (
  orderId: string,
  update: { status: string; accepted_at?: string; stripe_payment_intent_id?: string },
) => PromiseLike<unknown> | unknown

/**
 * The one place a completed session becomes an order status. Both the webhook and
 * the redirect confirmation call this, so the two paths cannot drift apart.
 * The caller owns the "only if still pending" guard, which is what makes it idempotent.
 */
export async function applyPaidTransition(
  session: PaidSession,
  update: StatusUpdater,
  options: { fallback?: LocalDevFallback; authorised?: boolean } = {},
): Promise<string | null> {
  const orderId = shouldApplyPaidTransition(session, options.fallback, options.authorised)
  if (!orderId) return null
  const paymentIntentId = paymentIntentIdOf(session)
  const status = statusForPaidOrder(session.payment_status ?? 'unpaid')
  await update(orderId, {
    status,
    // Auto-accept: accepted the moment it was paid. Without this, a paid order cancelled
    // later reads as a released card hold and drops out of sales (lib/admin/pipeline.ts).
    ...(status === ACCEPTED_STATUS && { accepted_at: new Date().toISOString() }),
    ...(paymentIntentId && { stripe_payment_intent_id: paymentIntentId }),
  })
  return orderId
}
