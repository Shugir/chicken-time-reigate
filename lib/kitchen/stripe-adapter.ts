// The one place the capture/cancel decision actually talks to Stripe. Kept apart
// from lib/kitchen/stripe-capture.ts so that file stays pure and testable: the
// SDK is *not* mocked, only wrapped.

import Stripe from 'stripe'
import type { PaymentIntentApi, IntentSnapshot } from './stripe-capture'

/** Marks a refund made by the kitchen rejecting a charged order, for the refund webhook. */
export const KITCHEN_REJECT_SOURCE = 'kitchen_reject'

function adapterOf(stripe: Stripe): PaymentIntentApi {
  return {
    async retrieve(id) {
      const intent = await stripe.paymentIntents.retrieve(id)
      const snapshot: IntentSnapshot = {
        id: intent.id,
        status: intent.status,
        capture_method: intent.capture_method,
        amount_capturable: intent.amount_capturable ?? 0,
      }
      return snapshot
    },
    capture(id) {
      return stripe.paymentIntents.capture(id)
    },
    cancel(id) {
      return stripe.paymentIntents.cancel(id)
    },
    refund(id) {
      // Refund the whole captured amount: a rejected order is never part-refunded.
      return stripe.refunds.create({ payment_intent: id, metadata: { source: KITCHEN_REJECT_SOURCE } })
    },
  }
}

let cached: { stripe: Stripe; api: PaymentIntentApi } | null = null

/** Throws when Stripe is not configured, which the routes report as a 503. */
export function livePaymentApi(): PaymentIntentApi {
  return clientFor().api
}

/** The cached client, built on first use. Throws when the key is missing. */
function clientFor(): { stripe: Stripe; api: PaymentIntentApi } {
  const key = process.env.STRIPE_SECRET_KEY
  if (!key) throw new Error('STRIPE_SECRET_KEY is not configured')

  if (!cached) {
    const stripe = new Stripe(key, { apiVersion: '2026-05-27.dahlia' })
    cached = { stripe, api: adapterOf(stripe) }
  }
  return cached
}

/**
 * A partial or full refund for a manual refund. The idempotency key makes a retried or
 * double-submitted request return the same Stripe refund instead of a second one. The same key
 * travels in the metadata so the refund webhook can match it to our row.
 */
export async function createStripeRefund(paymentIntentId: string, amountPence: number, idempotencyKey: string) {
  const refund = await clientFor().stripe.refunds.create(
    { payment_intent: paymentIntentId, amount: amountPence, metadata: { refund_key: idempotencyKey } },
    { idempotencyKey: `manual-refund:${idempotencyKey}` },
  )
  return { id: refund.id, status: refund.status ?? 'pending' }
}

/** A refund as it stands now, with how much its payment actually took from the card. */
export async function retrieveStripeRefund(refundId: string) {
  const refund = await clientFor().stripe.refunds.retrieve(refundId, { expand: ['payment_intent'] })
  const intent = refund.payment_intent && typeof refund.payment_intent === 'object' ? refund.payment_intent : null
  return {
    id: refund.id,
    amountPence: refund.amount,
    status: refund.status ?? 'pending',
    reason: refund.reason,
    failureReason: refund.failure_reason ?? null,
    createdAt: new Date(refund.created * 1000).toISOString(),
    paymentIntentId: intent?.id ?? null,
    receivedPence: intent?.amount_received ?? 0,
    metadata: refund.metadata ?? {},
  }
}

/** The order a payment was for, from the Checkout Session that took it. */
export async function orderIdOfPayment(paymentIntentId: string): Promise<string | null> {
  const { data } = await clientFor().stripe.checkout.sessions.list({ payment_intent: paymentIntentId, limit: 1 })
  return data[0]?.metadata?.orderId ?? null
}

/**
 * What Stripe says about a payment before refunding it: captured or not, and how much of
 * the charge is still refundable (received minus anything refunded, from any source).
 */
export async function retrieveRefundablePayment(paymentIntentId: string) {
  const intent = await clientFor().stripe.paymentIntents.retrieve(paymentIntentId, { expand: ['latest_charge'] })
  const charge = intent.latest_charge && typeof intent.latest_charge === 'object' ? intent.latest_charge : null
  const received = intent.amount_received ?? 0
  return {
    status: intent.status,
    receivedPence: received,
    refundablePence: Math.max(0, received - (charge?.amount_refunded ?? 0)),
  }
}

/** The intent with its charge's balance transaction, for the real Stripe fee. */
export async function retrievePaymentFee(paymentIntentId: string) {
  return clientFor().stripe.paymentIntents.retrieve(paymentIntentId, { expand: ['latest_charge.balance_transaction'] })
}

/** What the confirmation route needs from a Checkout Session — nothing more. */
export type CheckoutSessionSnapshot = {
  id: string
  payment_status: string | null
  payment_intent: string | { id: string; status?: string } | null
  metadata: Record<string, string> | null
}

/**
 * Three distinct answers, because the route must report them differently:
 * - `ok`          Stripe returned the session.
 * - `not_found`   Stripe returned 404: the id is wrong or the session was deleted.
 * - `unconfigured` no STRIPE_SECRET_KEY, so nothing could be verified at all.
 * Any other Stripe failure throws, so a network or auth problem is never
 * mistaken for a missing session.
 */
export type RetrieveSessionResult =
  | { status: 'ok'; session: CheckoutSessionSnapshot }
  | { status: 'not_found' }
  | { status: 'unconfigured' }

export async function retrieveCheckoutSession(sessionId: string): Promise<RetrieveSessionResult> {
  if (!process.env.STRIPE_SECRET_KEY) return { status: 'unconfigured' }

  let session: Awaited<ReturnType<Stripe['checkout']['sessions']['retrieve']>>
  try {
    // `payment_intent` MUST be expanded: a manual-capture session reports
    // `payment_status: 'unpaid'` while the card is authorised and held, and the
    // intent's own status (`requires_capture`) is the only evidence of that. Without
    // the expand, Stripe returns a bare id string with no status, so a real
    // authorisation reads as "not authorised" and the order never advances.
    session = await clientFor().stripe.checkout.sessions.retrieve(sessionId, { expand: ['payment_intent'] })
  } catch (err) {
    // Stripe's own 404 for an unknown id. Anything else (auth, network, rate
    // limit) is a real failure and propagates.
    if (err instanceof Stripe.errors.StripeInvalidRequestError && err.statusCode === 404) {
      return { status: 'not_found' }
    }
    throw err
  }

  const raw = session.payment_intent
  return {
    status: 'ok',
    session: {
      id: session.id,
      payment_status: session.payment_status ?? null,
      metadata: session.metadata ?? null,
      payment_intent:
        typeof raw === 'string' ? raw : raw ? { id: raw.id, status: raw.status } : null,
    },
  }
}
