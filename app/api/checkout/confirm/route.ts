import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { markPaid } from '@/lib/checkout/confirmation-email'
import { commitVoucherForSession } from '@/lib/vouchers/lifecycle'
import { retrieveCheckoutSession } from '@/lib/kitchen/stripe-adapter'
import {
  decideConfirmation,
  isAuthorisedSession,
  statusForConfirmedSession,
  type ConfirmableOrder,
  type EditablePaidSession,
} from '@/lib/checkout/confirmation'

export const dynamic = 'force-dynamic'

/**
 * Backstop for a missed `checkout.session.completed`: re-reads the Checkout Session
 * straight from Stripe and applies exactly the transition the webhook would have
 * applied. Idempotent through the same `.eq('status', 'pending')` guard, so webhook
 * and redirect can both fire without capturing or advancing anything twice.
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null)
  const orderId = typeof body?.orderId === 'string' ? body.orderId : null
  const sessionId = typeof body?.sessionId === 'string' ? body.sessionId : null
  if (!orderId || !sessionId) {
    return NextResponse.json(
      { ok: false, reason: 'bad_request', message: 'orderId and sessionId are required' },
      { status: 400 },
    )
  }

  const [orderRes, settingsRes] = await Promise.all([
    supabaseAdmin.from('orders').select('id, status, stripe_session_id').eq('id', orderId).maybeSingle(),
    supabaseAdmin.from('store_settings').select('auto_accept_orders').eq('id', 1).maybeSingle(),
  ])

  const hasStripeKey = Boolean(process.env.STRIPE_SECRET_KEY)
  const nodeEnv = process.env.NODE_ENV

  // Without a key there is no real session to verify, which is the one case the
  // keyless local fallback in lib/checkout/confirmation.ts allows. With a key,
  // "Stripe says no such session" is a 404 — not the same thing as Stripe being
  // unavailable, which is the only 503 here.
  let session: EditablePaidSession | null
  if (!hasStripeKey) {
    session = { id: sessionId, payment_status: 'unpaid', payment_intent: null, metadata: { orderId } }
  } else {
    const retrieved = await retrieveCheckoutSession(sessionId).catch((err) => {
      console.error('Checkout confirm: could not retrieve session', err)
      return null
    })
    if (!retrieved) {
      return NextResponse.json(
        { ok: false, reason: 'stripe_unavailable', message: 'Could not reach Stripe to read the payment session' },
        { status: 503 },
      )
    }
    if (retrieved.status === 'unconfigured') {
      return NextResponse.json(
        { ok: false, reason: 'stripe_unavailable', message: 'Stripe is not configured' },
        { status: 503 },
      )
    }
    session = retrieved.status === 'ok' ? retrieved.session : null
  }

  const ctx = {
    nodeEnv,
    hasStripeKey,
    autoAccept: settingsRes.data?.auto_accept_orders ?? false,
  }

  const decision = decideConfirmation({
    order: (orderRes.data ?? null) as ConfirmableOrder | null,
    session,
    ctx,
  })
  if (!decision.ok && decision.reason === 'already_decided') {
    // The webhook got here first, which is the normal case: report where the order is now.
    return NextResponse.json({ ok: true, orderId, status: orderRes.data?.status })
  }
  if (!decision.ok) {
    const status = decision.reason === 'not_found' || decision.reason === 'session_not_found' ? 404 : 409
    return NextResponse.json(decision, { status })
  }

  // Narrowed by the decision: a non-null session was required to get here.
  const confirmed = session as EditablePaidSession

  if (!(await markPaid(confirmed, { authorised: isAuthorisedSession(confirmed) }))) {
    return NextResponse.json(
      { ok: false, reason: 'update_failed', message: 'Could not save the confirmation' },
      { status: 500 },
    )
  }
  // A failure is logged and left to the webhook, which retries; the payment itself stands.
  await commitVoucherForSession(confirmed)

  return NextResponse.json({
    ok: true,
    orderId,
    status: statusForConfirmedSession(confirmed.payment_status ?? 'unpaid', ctx),
  })
}
