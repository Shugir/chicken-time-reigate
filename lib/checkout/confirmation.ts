import type { PaidSession } from '@/lib/kitchen/webhook-transition'
import { ACCEPTED_STATUS, INCOMING_STATUS } from '@/lib/kitchen/accept'

/**
 * Where the confirmation runs. `hasStripeKey` decides whether the session came from
 * real Stripe (and can be verified) or from the keyless local checkout stub.
 */
export interface ConfirmationContext {
  nodeEnv: string | undefined
  hasStripeKey: boolean
  /** store_settings.auto_accept_orders; only consulted for the keyless local path. */
  autoAccept?: boolean
}

export type EditablePaidSession = PaidSession & { id: string }

export interface ConfirmableOrder {
  id: string
  status: string
  stripe_session_id: string | null
}

export type ConfirmRejection =
  | 'not_found'
  | 'already_decided'
  | 'session_not_found'
  | 'session_mismatch'
  | 'not_authorised'

export type ConfirmDecision =
  | { ok: true; orderId: string }
  | { ok: false; reason: ConfirmRejection; message: string }

/** Development with no Stripe key: there is no real session to verify. */
function isKeylessDev(ctx: ConfirmationContext): boolean {
  return ctx.nodeEnv === 'development' && !ctx.hasStripeKey
}

/** `requires_capture` is a card that was authorised and is holding money. */
export function isAuthorisedSession(session: PaidSession): boolean {
  if (session.payment_status === 'paid' || session.payment_status === 'no_payment_required') return true
  const raw = session.payment_intent
  return typeof raw === 'object' && raw !== null && (raw as { status?: string }).status === 'requires_capture'
}

/**
 * A keyless local stub can never report a real authorisation, so it follows the shop
 * setting directly: auto-accept ON means the local demo reaches the kitchen. Every
 * verified path uses the same rule the webhook uses — captured means cook, an
 * authorised hold waits for the shop.
 */
export function statusForConfirmedSession(paymentStatus: string, ctx: ConfirmationContext): string {
  if (paymentStatus === 'paid' || paymentStatus === 'no_payment_required') return ACCEPTED_STATUS
  if (isKeylessDev(ctx) && ctx.autoAccept !== false) return ACCEPTED_STATUS
  return INCOMING_STATUS
}

export function decideConfirmation(input: {
  order: ConfirmableOrder | null
  /** null when Stripe does not recognise the session id at all. */
  session: EditablePaidSession | null
  ctx: ConfirmationContext
}): ConfirmDecision {
  const { order, session, ctx } = input
  if (!order) return { ok: false, reason: 'not_found', message: 'Order not found' }
  if (!session) {
    // Stripe answered "no such session": the id is wrong or the session was deleted.
    // Distinct from Stripe being unreachable or unconfigured, which the route reports itself.
    return { ok: false, reason: 'session_not_found', message: 'This payment session was not found' }
  }
  const belongs =
    session.metadata?.orderId === order.id
    && (!order.stripe_session_id || order.stripe_session_id === session.id)
  if (!belongs) {
    return { ok: false, reason: 'session_mismatch', message: 'This session does not belong to this order' }
  }
  // After the ownership check, so only the order's own session is told it is settled.
  if (order.status !== 'pending') {
    return { ok: false, reason: 'already_decided', message: 'This order has already been confirmed' }
  }
  if (!isAuthorisedSession(session) && !isKeylessDev(ctx)) {
    return { ok: false, reason: 'not_authorised', message: 'The payment has not been authorised yet' }
  }
  return { ok: true, orderId: order.id }
}
