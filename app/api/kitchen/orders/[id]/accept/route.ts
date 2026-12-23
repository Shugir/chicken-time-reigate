import { NextRequest, NextResponse, after } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { getUserPermissions, hasPermission } from '@/lib/get-user-permissions'
import { sendOrderConfirmation } from '@/lib/checkout/confirmation-email'
import { canAccept, buildAcceptUpdate, type AcceptableOrder } from '@/lib/kitchen/accept'
import { settlePayment } from '@/lib/kitchen/stripe-capture'
import { livePaymentApi } from '@/lib/kitchen/stripe-adapter'
import { awardOrderPoints } from '@/lib/loyalty/award'
import { recordStripeFee } from '@/lib/reports/stripe-fees'
import { notifyCustomerOrderStatus, schedulePush } from '@/lib/pwa/web-push'

export const dynamic = 'force-dynamic'

/**
 * Accept an order awaiting the shop: capture the authorised card, then release it
 * to the kitchen. Money first, status second — if the capture fails the order
 * stays in Incoming rather than being cooked unpaid.
 */
export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const perms = await getUserPermissions()
  if (!perms || !hasPermission(perms, 'Kitchen')) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const { id } = await params

  const { data: order, error } = await supabaseAdmin
    .from('orders')
    .select('id, status, stripe_payment_intent_id, stripe_session_id, user_id')
    .eq('id', id)
    .single()

  if (error || !order) return NextResponse.json({ error: 'Order not found' }, { status: 404 })

  const acceptable = order as unknown as AcceptableOrder
  if (!canAccept(acceptable)) {
    return NextResponse.json(
      { error: 'This order is no longer awaiting acceptance' },
      { status: 409 },
    )
  }

  // No intent id means the card was never authorised (an abandoned checkout):
  // accepting it would promise food nobody paid for.
  if (!acceptable.stripe_payment_intent_id) {
    return NextResponse.json(
      { error: 'This order has no authorised payment' },
      { status: 409 },
    )
  }

  let settlement
  try {
    settlement = await settlePayment(acceptable.stripe_payment_intent_id, 'accept', livePaymentApi())
  } catch (err) {
    console.error('Kitchen accept: Stripe capture failed', err)
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Payment capture failed' },
      { status: 502 },
    )
  }

  if (settlement.outcome === 'uncapturable') {
    return NextResponse.json(
      { error: 'The card authorisation has expired. Reject this order and ask the customer to reorder.' },
      { status: 409 },
    )
  }

  // Still guarded on the status so a double-click cannot accept twice.
  const { data: updated, error: updateError } = await supabaseAdmin
    .from('orders')
    .update(buildAcceptUpdate(new Date()))
    .eq('id', id)
    .eq('status', 'pending_approval')
    .select('id')
    .maybeSingle()

  if (updateError) {
    // The money moved but the order did not: surface it loudly, never silently.
    console.error('Kitchen accept: captured but status update failed', updateError)
    return NextResponse.json({ error: updateError.message }, { status: 500 })
  }
  if (!updated) return NextResponse.json({ error: 'Order was already handled' }, { status: 409 })

  // The customer's one email: the kitchen has confirmed the order. after() keeps
  // the function alive until the send finishes.
  after(() => sendOrderConfirmation(order.id, order.user_id))
  // The real Stripe fee, for Reports. Runs after the response and never fails the accept.
  after(() => recordStripeFee(order.id, acceptable.stripe_payment_intent_id))
  // The card has been charged, so the customer's points are earned.
  after(() => awardOrderPoints(order.id))
  // Customer push: confirmed and being prepared. Never blocks or fails the accept.
  schedulePush(() => notifyCustomerOrderStatus(order.id, 'preparing'))

  return NextResponse.json({ success: true, outcome: settlement.outcome })
}
