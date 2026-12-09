import { NextRequest, NextResponse, after } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { getUserPermissions, hasPermission } from '@/lib/get-user-permissions'
import { sendOrderStatusEmail } from '@/lib/email'
import { canAccept, buildAcceptUpdate, type AcceptableOrder } from '@/lib/kitchen/accept'
import { settlePayment } from '@/lib/kitchen/stripe-capture'
import { livePaymentApi } from '@/lib/kitchen/stripe-adapter'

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
    .select('id, status, stripe_payment_intent_id, stripe_session_id, user_id, customer_email, customer_name, total_amount, delivery_address, order_items(item_name, quantity)')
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

  {
    // Receipt address typed at checkout first, else the account email. after() keeps
    // the function alive until the send finishes.
    const target = order
    after(async () => {
      let email: string | null = target.customer_email ?? null
      if (!email && target.user_id) {
        const { data } = await supabaseAdmin.auth.admin.getUserById(target.user_id)
        email = data.user?.email ?? null
      }
      if (!email) return
      const items = (target.order_items as Array<{ item_name: string | null; quantity: number }> ?? [])
        .map((i) => ({ name: i.item_name ?? 'Item', quantity: i.quantity }))
      await sendOrderStatusEmail(
        {
          id: target.id,
          customer_name: target.customer_name,
          total_amount: Number(target.total_amount),
          delivery_address: target.delivery_address,
          items,
        },
        'cooking',
        email,
      )
    })
  }

  return NextResponse.json({ success: true, outcome: settlement.outcome })
}
