// The order status transitions staff can make, and everything that goes with one: Stripe
// capture or release, timestamps, driver status, vouchers, points, email and push alerts.
//
// The Kitchen and Dispatch boards (/ops) and Order Management > Orders all call these, so
// a step behaves the same wherever it is taken. None of them checks who is calling: the
// route must do that first.

import { NextResponse, after } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { sendOrderConfirmation } from '@/lib/checkout/confirmation-email'
import { pingDrivers } from '@/lib/driver/assignment-ping'
import { canAccept, canReject, buildAcceptUpdate, buildRejectUpdate, type AcceptableOrder } from '@/lib/kitchen/accept'
import { settlePayment } from '@/lib/kitchen/stripe-capture'
import { livePaymentApi } from '@/lib/kitchen/stripe-adapter'
import { awardOrderPoints } from '@/lib/loyalty/award'
import { buildDispatchActionUpdate } from '@/lib/order-status'
import { notifyCustomerOrderStatus, pushForOrderUpdate, schedulePush } from '@/lib/pwa/web-push'
import { recordStripeFee } from '@/lib/reports/stripe-fees'
import { reinstateVoucherOnCancel } from '@/lib/vouchers/lifecycle'

/**
 * Accept an order awaiting the shop: capture the authorised card, then release it
 * to the kitchen. Money first, status second — if the capture fails the order
 * stays in Incoming rather than being cooked unpaid.
 */
export async function acceptOrder(id: string): Promise<NextResponse> {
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

/**
 * Reject an order awaiting the shop: release the money, then close the order.
 * Money first again — if the release fails, the order must stay in Incoming so
 * staff can retry, rather than vanish while the customer's card is still held.
 */
export async function rejectOrder(
  id: string,
  body: { reason?: unknown; reinstate_voucher?: unknown } | null,
): Promise<NextResponse> {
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

/** A status, driver or delivery change from the Kitchen board. */
export async function updateFromKitchen(
  id: string,
  { status, driver_id, delivery_status }: { status?: string; driver_id?: string | null; delivery_status?: string | null },
): Promise<NextResponse> {
  // Fetch current driver when we need to manage driver status transitions
  const needsDriverLookup =
    status === 'preparing' || // revert: must free old driver
    (driver_id !== undefined && status === undefined) // reassign: swap old → new
  let oldDriverId: string | null = null
  if (needsDriverLookup) {
    const { data } = await supabaseAdmin.from('orders').select('driver_id').eq('id', id).single()
    oldDriverId = data?.driver_id ?? null
  }

  const updates: Record<string, unknown> = {}
  if (status          !== undefined) updates.status          = status
  if (driver_id       !== undefined) updates.driver_id       = driver_id
  if (delivery_status !== undefined) updates.delivery_status = delivery_status

  const { error } = await supabaseAdmin
    .from('orders')
    .update(updates)
    .eq('id', id)

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // Driver status management
  if (status === 'preparing' && oldDriverId) {
    // Revert to prep: free the previously assigned driver
    await supabaseAdmin.from('drivers').update({ status: 'available' }).eq('id', oldDriverId)
  } else if (status === 'dispatched' && driver_id) {
    // Initial dispatch: mark driver on_delivery
    await supabaseAdmin.from('drivers').update({ status: 'on_delivery' }).eq('id', driver_id)
  } else if (driver_id !== undefined && driver_id !== null && status === undefined) {
    // Reassignment: free old driver, assign new
    if (oldDriverId && oldDriverId !== driver_id) {
      await supabaseAdmin.from('drivers').update({ status: 'available' }).eq('id', oldDriverId)
    }
    await supabaseAdmin.from('drivers').update({ status: 'on_delivery' }).eq('id', driver_id)
  }

  if (driver_id !== undefined || status !== undefined) await pingDrivers([oldDriverId, driver_id])
  // Driver and customer push alerts: after the response, never failing this update.
  pushForOrderUpdate(id, updates, oldDriverId)

  return NextResponse.json({ success: true })
}

// Recompute a driver's status from their live workload: any order still
// out_for_delivery → on_delivery, otherwise free them (available).
async function syncDriverStatus(driverId: string | null) {
  if (!driverId) return
  const { count } = await supabaseAdmin
    .from('orders')
    .select('id', { count: 'exact', head: true })
    .eq('driver_id', driverId)
    .eq('delivery_status', 'out_for_delivery')
  await supabaseAdmin
    .from('drivers')
    .update({ status: (count ?? 0) > 0 ? 'on_delivery' : 'available' })
    .eq('id', driverId)
}

export interface DispatchUpdate {
  order_id: string
  driver_id?: string | null
  stop_sequence?: number
  action?: 'delivered' | 'failed' | 'send_back' | 'remake' | 'cancel' | 'hold'
  failure_reason?: string
  driver_notes?: string
  /** With `cancel`: false keeps the customer's voucher spent. Absent means give it back. */
  reinstate_voucher?: boolean
}

/** An assignment, stop order, note or outcome from the Dispatch board. */
export async function updateFromDispatch(body: DispatchUpdate): Promise<NextResponse> {
  const { order_id, driver_id, stop_sequence, action, failure_reason, driver_notes, reinstate_voucher } = body

  if (!order_id) return NextResponse.json({ error: 'order_id required' }, { status: 400 })

  // Driver currently on this order — needed to free them on unassign/complete
  const { data: prevOrder } = await supabaseAdmin
    .from('orders')
    .select('driver_id')
    .eq('id', order_id)
    .maybeSingle()
  const prevDriverId: string | null = prevOrder?.driver_id ?? null

  const update: Record<string, unknown> = {}

  // ── Action shortcuts ──────────────────────────────────────────────────────
  if (action) {
    Object.assign(update, buildDispatchActionUpdate(action, failure_reason))
  }

  // ── Driver note ───────────────────────────────────────────────────────────
  if (typeof driver_notes !== 'undefined') {
    update.driver_notes = driver_notes
  }

  // ── Driver assignment ─────────────────────────────────────────────────────
  if (typeof driver_id !== 'undefined' && !action) {
    update.driver_id = driver_id ?? null
    if (driver_id) {
      update.delivery_status = 'out_for_delivery'
      update.status = 'dispatched'
      if (typeof stop_sequence === 'undefined') {
        const { data: existing } = await supabaseAdmin
          .from('orders')
          .select('stop_sequence')
          .eq('driver_id', driver_id)
          .eq('delivery_status', 'out_for_delivery')
          .neq('id', order_id)
          .order('stop_sequence', { ascending: false })
          .limit(1)
        update.stop_sequence = existing && existing.length > 0
          ? existing[0].stop_sequence + 1
          : 1
      }
    } else {
      update.delivery_status = null
      update.status = 'ready'
      update.stop_sequence = 1
    }
  }

  // ── Stop sequence (with conflict resolution) ──────────────────────────────
  if (typeof stop_sequence !== 'undefined' && stop_sequence !== null && !action) {
    let resolvedDriverId: string | null =
      typeof driver_id !== 'undefined' ? driver_id ?? null : null

    if (!resolvedDriverId) {
      const { data: current } = await supabaseAdmin
        .from('orders')
        .select('driver_id')
        .eq('id', order_id)
        .maybeSingle()
      resolvedDriverId = current?.driver_id ?? null
    }

    if (resolvedDriverId) {
      const { data: conflict } = await supabaseAdmin
        .from('orders')
        .select('id')
        .eq('driver_id', resolvedDriverId)
        .eq('stop_sequence', stop_sequence)
        .eq('delivery_status', 'out_for_delivery')
        .neq('id', order_id)
        .maybeSingle()

      if (conflict) {
        await supabaseAdmin
          .from('orders')
          .update({ stop_sequence: stop_sequence + 1 })
          .eq('id', conflict.id)
      }
    }

    update.stop_sequence = stop_sequence
  }

  if (Object.keys(update).length === 0) {
    return NextResponse.json({ error: 'Nothing to update' }, { status: 400 })
  }

  const { error } = await supabaseAdmin
    .from('orders')
    .update(update)
    .eq('id', order_id)

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // Keep drivers.status in sync so freed drivers no longer show "on delivery"
  const affected = new Set<string>()
  if (prevDriverId) affected.add(prevDriverId)
  if (typeof driver_id === 'string' && driver_id) affected.add(driver_id)
  await Promise.all([...affected].map(syncDriverStatus))
  await pingDrivers(affected)
  // Driver and customer push alerts: after the response, never failing this update.
  pushForOrderUpdate(order_id, update, prevDriverId)

  const voucher_reinstated = action === 'cancel' && await reinstateVoucherOnCancel(order_id, reinstate_voucher)

  // No customer email here: the only customer email is the one sent when the
  // kitchen accepts the order (lib/checkout/confirmation-email.ts).
  return NextResponse.json({ success: true, ...(action === 'cancel' && { voucher_reinstated }) })
}
