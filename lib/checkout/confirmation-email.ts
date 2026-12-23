// One customer email per order: "Order Confirmed", sent the moment the order is
// accepted. Normally that is the kitchen pressing Accept. When the shop runs with
// auto-accept, payment moves the order straight to accepted, so the paid
// transition sends it instead. Nothing is sent at checkout or for later steps.

import { after } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { sendOrderConfirmedEmail, type EmailOrderData } from '@/lib/email'
import { applyPaidTransition, type LocalDevFallback, type PaidSession } from '@/lib/kitchen/webhook-transition'
import { ACCEPTED_STATUS } from '@/lib/kitchen/accept'
import { awardOrderPoints } from '@/lib/loyalty/award'
import { recordStripeFee } from '@/lib/reports/stripe-fees'
import { notifyStaffNewOrder, schedulePush } from '@/lib/pwa/web-push'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export interface ConfirmationOrderRow {
  id: string
  customer_name: string | null
  customer_email: string | null
  total_amount: number | string
  delivery_address: string | null
  order_items: Array<{ item_name: string | null; quantity: number; notes: string | null; unit_price: number | string | null }> | null
}

/** The receipt address typed at checkout, if it looks like an email. */
export function receiptAddressOf(order: Pick<ConfirmationOrderRow, 'customer_email'>): string | null {
  const email = order.customer_email?.trim()
  return email && EMAIL_RE.test(email) ? email : null
}

export function confirmationEmailData(order: ConfirmationOrderRow): EmailOrderData {
  return {
    id: order.id,
    customer_name: order.customer_name,
    total_amount: Number(order.total_amount),
    delivery_address: order.delivery_address,
    items: (order.order_items ?? []).map((i) => ({
      // A free reward line is priced at 0 and carries its note.
      name: Number(i.unit_price) === 0 && i.notes ? `${i.item_name ?? 'Item'} (${i.notes})` : (i.item_name ?? 'Item'),
      quantity: i.quantity,
    })),
  }
}

/**
 * Loads the order and emails the receipt address typed at checkout, falling back
 * to the account email for signed-in customers.
 */
export async function sendOrderConfirmation(orderId: string, userId: string | null): Promise<void> {
  const { data: order, error } = await supabaseAdmin
    .from('orders')
    .select('id, customer_name, customer_email, total_amount, delivery_address, order_items(item_name, quantity, notes, unit_price)')
    .eq('id', orderId)
    .maybeSingle()
  if (error || !order) {
    console.error('Order confirmation email: could not load order', orderId, error)
    return
  }
  let email = receiptAddressOf(order as ConfirmationOrderRow)
  if (!email && userId) {
    const { data } = await supabaseAdmin.auth.admin.getUserById(userId)
    email = data.user?.email ?? null
  }
  await sendOrderConfirmedEmail(confirmationEmailData(order as ConfirmationOrderRow), email)
}

/**
 * Applies the paid transition (only while the order is still `pending`). The
 * webhook and the redirect confirmation both call this; only the call whose update
 * actually changed the row may send, and only when the order skipped the kitchen's
 * Accept step. after() keeps the serverless function alive until the send finishes.
 *
 * False means the order could not be saved and the caller should have it retried. An order
 * that had already moved on is not a failure.
 */
export async function markPaid(
  session: PaidSession,
  options: { fallback?: LocalDevFallback; authorised?: boolean } = {},
): Promise<boolean> {
  type Flipped = {
    id: string; user_id: string | null; status: string; stripe_payment_intent_id: string | null
    total_amount?: number | string | null; order_type?: string | null
  }
  let flipped: Flipped | null = null
  let saved = true
  await applyPaidTransition(
    session,
    async (orderId, update) => {
      const { data, error } = await supabaseAdmin
        .from('orders')
        .update(update)
        .eq('id', orderId)
        .eq('status', 'pending')
        .select('id, user_id, status, stripe_payment_intent_id, total_amount, order_type')
      if (error) {
        console.error('Paid transition failed', orderId, error)
        saved = false
      }
      flipped = data?.[0] ?? null
    },
    options,
  )
  const moved = flipped as Flipped | null
  // Staff push alert for the new paid order. Fire-and-forget after the response: a push
  // failure or missing VAPID key can never touch payment confirmation.
  if (moved) {
    const paidOrder = moved
    schedulePush(() => notifyStaffNewOrder(paidOrder))
  }
  if (moved?.status === ACCEPTED_STATUS) {
    after(() => sendOrderConfirmation(moved.id, moved.user_id))
    // Auto-capture took the money at checkout: record the real Stripe fee, never blocking.
    after(() => recordStripeFee(moved.id, moved.stripe_payment_intent_id))
    after(() => awardOrderPoints(moved.id))
  }
  return saved
}
