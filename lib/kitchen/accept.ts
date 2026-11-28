// Pure rules for the kitchen's manual acceptance. Kept out of the route so the
// state machine can be tested without a database or a Stripe key; the route owns
// the side effects (capture, cancel, email, realtime) only.
//
// `orders.status` is the order_status enum, which has no `rejected` member, so a
// rejection reuses the existing `cancelled` state and explains itself through
// rejection_reason.

export const INCOMING_STATUS = 'pending_approval'
export const ACCEPTED_STATUS = 'preparing'
export const REJECTED_STATUS = 'cancelled'

/** The default when staff reject without typing why — never an empty column. */
export const DEFAULT_REJECTION_REASON = 'Not accepted by the shop'

export interface AcceptableOrder {
  status: string
  stripe_payment_intent_id: string | null
  stripe_session_id: string | null
}

/**
 * Only an order the shop has not yet ruled on can be accepted. `pending` is an
 * abandoned checkout (no authorised card), so accepting it would promise food
 * that was never paid for.
 */
export function canAccept(order: AcceptableOrder): boolean {
  return order.status === INCOMING_STATUS
}

/** Rejecting is also the only exit for an incoming order, so it needs the same guard. */
export function canReject(order: AcceptableOrder): boolean {
  return order.status === INCOMING_STATUS
}

export function buildAcceptUpdate(now: Date): Record<string, unknown> {
  return {
    status: ACCEPTED_STATUS,
    accepted_at: now.toISOString(),
    rejection_reason: null,
  }
}

export function buildRejectUpdate(reason?: string): Record<string, unknown> {
  return {
    status: REJECTED_STATUS,
    rejection_reason: reason?.trim() || DEFAULT_REJECTION_REASON,
  }
}
