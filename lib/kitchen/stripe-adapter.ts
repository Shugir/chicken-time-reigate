// The one place the capture/cancel decision actually talks to Stripe. Kept apart
// from lib/kitchen/stripe-capture.ts so that file stays pure and testable: the
// SDK is *not* mocked, only wrapped.

import Stripe from 'stripe'
import type { PaymentIntentApi, IntentSnapshot } from './stripe-capture'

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
      return stripe.refunds.create({ payment_intent: id })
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

/** What the confirmation route needs from a Checkout Session — nothing more. */
export type CheckoutSessionSnapshot = {
  id: string
  payment_status: string | null
  payment_intent: string | { id: string; status?: string } | null
  metadata: Record<string, string> | null
}

/**
 * Re-reads a session straight from Stripe, which is the only trustworthy statement
 * of whether it was paid. Returns null when Stripe is not configured, so the route
 * can answer 503 instead of treating it as "not paid".
 */
export async function retrieveCheckoutSession(sessionId: string): Promise<CheckoutSessionSnapshot | null> {
  if (!process.env.STRIPE_SECRET_KEY) return null
  const session = await clientFor().stripe.checkout.sessions.retrieve(sessionId)
  const raw = session.payment_intent
  return {
    id: session.id,
    payment_status: session.payment_status ?? null,
    metadata: session.metadata ?? null,
    payment_intent:
      typeof raw === 'string' ? raw : raw ? { id: raw.id, status: raw.status } : null,
  }
}
