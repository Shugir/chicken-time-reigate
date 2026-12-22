import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { getUserPermissions, hasPermission } from '@/lib/get-user-permissions'
import { canReject, buildRejectUpdate, type AcceptableOrder } from '@/lib/kitchen/accept'
import { settlePayment } from '@/lib/kitchen/stripe-capture'
import { livePaymentApi } from '@/lib/kitchen/stripe-adapter'
import { reinstateVoucherOnCancel } from '@/lib/vouchers/lifecycle'

export const dynamic = 'force-dynamic'

/**
 * Reject an order awaiting the shop: release the money, then close the order.
 * Money first again — if the release fails, the order must stay in Incoming so
 * staff can retry, rather than vanish while the customer's card is still held.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const perms = await getUserPermissions()
  if (!perms || !hasPermission(perms, 'Kitchen')) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const { id } = await params
  const body = await request.json().catch(() => null)
  const reason = typeof body?.reason === 'string' ? body.reason : undefined

  const { data: order, error } = await supabaseAdmin
    .from('orders')
    .select('id, status, stripe_payment_intent_id, stripe_session_id, customer_name')
    .eq('id', id)
    .single()

  if (error || !order) return NextResponse.json({ error: 'Order not found' }, { status: 404 })

  const rejectable = order as unknown as AcceptableOrder
  if (!canReject(rejectable)) {
    return NextResponse.json(
      { error: 'This order is no longer awaiting acceptance' },
      { status: 409 },
    )
  }

  // An order with no intent never authorised a card, so there is nothing to release.
  if (rejectable.stripe_payment_intent_id) {
    try {
      await settlePayment(rejectable.stripe_payment_intent_id, 'reject', livePaymentApi())
    } catch (err) {
      console.error('Kitchen reject: Stripe release failed', err)
      return NextResponse.json(
        { error: err instanceof Error ? err.message : 'Could not release the customer’s payment' },
        { status: 502 },
      )
    }
  }

  const { data: updated, error: updateError } = await supabaseAdmin
    .from('orders')
    .update(buildRejectUpdate(reason))
    .eq('id', id)
    .eq('status', 'pending_approval')
    .select('id')
    .maybeSingle()

  if (updateError) return NextResponse.json({ error: updateError.message }, { status: 500 })
  if (!updated) return NextResponse.json({ error: 'Order was already handled' }, { status: 409 })

  // The customer gets their voucher back unless staff send reinstate_voucher: false.
  const voucher_reinstated = await reinstateVoucherOnCancel(id, body?.reinstate_voucher)
  return NextResponse.json({ success: true, voucher_reinstated })
}
