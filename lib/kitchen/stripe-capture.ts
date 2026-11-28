// Decides what to do with a PaymentIntent when the kitchen accepts or rejects.
//
// Accept captures the authorisation; reject releases it. Stripe's own state is the
// source of truth, not our row: a webhook may have captured the money a moment
// before staff clicked Accept, and capturing twice would be wrong. Every branch
// below therefore starts by retrieving the intent.

export interface IntentSnapshot {
  id: string
  status: string
  capture_method: string | null
  amount_capturable: number
}

/** Retrying a capture that already happened must not be reported as a failure. */
function isAlreadyCaptured(intent: IntentSnapshot): boolean {
  // Only a succeeded intent proves the money is in. A canceled or expired intent
  // also holds nothing, but it must NOT read as paid — the order is uncapturable.
  return intent.status === 'succeeded'
}

export type SettleAction = 'accept' | 'reject'

/**
 * captured          money taken by this call
 * already_captured  money was already taken (webhook or auto-capture) — nothing to do
 * released          an uncaptured hold cancelled; the customer's funds return at once
 * refunded          money had been taken, so it was refunded instead
 * uncapturable      the hold expired or the intent cannot be captured — do not cook
 */
export type SettleOutcome = 'captured' | 'already_captured' | 'released' | 'refunded' | 'uncapturable'

export interface PaymentIntentApi {
  retrieve(id: string): Promise<IntentSnapshot | null>
  capture(id: string): Promise<unknown>
  cancel(id: string): Promise<unknown>
  refund(id: string): Promise<unknown>
}

export async function settlePayment(
  paymentIntentId: string,
  action: SettleAction,
  stripe: PaymentIntentApi,
): Promise<{ outcome: SettleOutcome; intent: IntentSnapshot | null }> {
  let intent: IntentSnapshot | null
  try {
    intent = await stripe.retrieve(paymentIntentId)
  } catch {
    // Stripe not configured or intent unknown: nothing can have been captured by us.
    intent = null
  }

  if (!intent) {
    return { outcome: action === 'accept' ? 'uncapturable' : 'released', intent: null }
  }

  if (action === 'accept') {
    if (isAlreadyCaptured(intent)) return { outcome: 'already_captured', intent }
    // Anything that is not an open manual authorisation cannot be captured now.
    if (intent.status !== 'requires_capture') return { outcome: 'uncapturable', intent }

    await stripe.capture(intent.id)
    return { outcome: 'captured', intent }
  }

  if (intent.status === 'succeeded') {
    await stripe.refund(intent.id)
    return { outcome: 'refunded', intent }
  }

  if (intent.status === 'requires_capture' || intent.status === 'requires_payment_method') {
    await stripe.cancel(intent.id)
    return { outcome: 'released', intent }
  }

  // canceled / processing-and-done / anything terminal: the hold is already gone.
  return { outcome: 'released', intent }
}
