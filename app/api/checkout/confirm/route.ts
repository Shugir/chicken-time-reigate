import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { applyPaidTransition } from '@/lib/kitchen/webhook-transition'
import { retrieveCheckoutSession } from '@/lib/kitchen/stripe-adapter'
import {
  decideConfirmation,
  statusForConfirmedSession,
  type ConfirmableOrder,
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
  // keyless local fallback in lib/checkout/confirmation.ts allows.
  const session = hasStripeKey
    ? await retrieveCheckoutSession(sessionId).catch((err) => {
        console.error('Checkout confirm: could not retrieve session', err)
        return null
      })
    : { id: sessionId, payment_status: 'unpaid', payment_intent: null, metadata: { orderId } }

  if (!session) {
    return NextResponse.json(
      { ok: false, reason: 'stripe_unavailable', message: 'Could not read the payment session' },
      { status: 503 },
    )
  }

  const ctx = {
    nodeEnv,
    hasStripeKey,
    autoAccept: settingsRes.data?.auto_accept_orders ?? true,
  }

  const decision = decideConfirmation({
    order: (orderRes.data ?? null) as ConfirmableOrder | null,
    session,
    ctx,
  })
  if (!decision.ok) {
    return NextResponse.json(decision, { status: decision.reason === 'not_found' ? 404 : 409 })
  }

  const authorised =
    typeof session.payment_intent === 'object'
    && session.payment_intent !== null
    && session.payment_intent.status === 'requires_capture'

  await applyPaidTransition(
    session,
    (id, update) => supabaseAdmin.from('orders').update(update).eq('id', id).eq('status', 'pending'),
    { authorised },
  )

  return NextResponse.json({
    ok: true,
    orderId,
    status: statusForConfirmedSession(session.payment_status ?? 'unpaid', ctx),
  })
}
