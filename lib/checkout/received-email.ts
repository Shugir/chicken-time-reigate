// The "Order received" email goes out once payment succeeds, never at session
// creation. The webhook and the redirect confirmation both try the same
// pending -> paid update; only the call whose update actually changes the row
// sends, so the customer gets exactly one email whichever path wins.

import { after } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { sendOrderStatusEmail, type EmailOrderData } from '@/lib/email'
import { applyPaidTransition, type LocalDevFallback, type PaidSession } from '@/lib/kitchen/webhook-transition'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export interface ReceivedOrderRow {
  id: string
  customer_name: string | null
  customer_email: string | null
  total_amount: number | string
  delivery_address: string | null
  order_items: Array<{ item_name: string | null; quantity: number; notes: string | null; unit_price: number | string | null }> | null
}

/** The receipt address typed at checkout, if it looks like an email. */
export function receiptAddressOf(order: Pick<ReceivedOrderRow, 'customer_email'>): string | null {
  const email = order.customer_email?.trim()
  return email && EMAIL_RE.test(email) ? email : null
}

export function receivedEmailData(order: ReceivedOrderRow): EmailOrderData {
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

async function sendReceivedEmail(orderId: string, userId: string | null): Promise<void> {
  const { data: order, error } = await supabaseAdmin
    .from('orders')
    .select('id, customer_name, customer_email, total_amount, delivery_address, order_items(item_name, quantity, notes, unit_price)')
    .eq('id', orderId)
    .maybeSingle()
  if (error || !order) {
    console.error('Order received email: could not load order', orderId, error)
    return
  }
  let email = receiptAddressOf(order as ReceivedOrderRow)
  if (!email && userId) {
    const { data } = await supabaseAdmin.auth.admin.getUserById(userId)
    email = data.user?.email ?? null
  }
  await sendOrderStatusEmail(receivedEmailData(order as ReceivedOrderRow), 'received', email)
}

/**
 * Applies the paid transition (only while the order is still `pending`) and, when
 * this call is the one that moved it, schedules the "Order received" email.
 * after() keeps the serverless function alive until the send finishes.
 */
export async function markPaidAndNotify(
  session: PaidSession,
  options: { fallback?: LocalDevFallback; authorised?: boolean } = {},
): Promise<void> {
  let flipped: { id: string; user_id: string | null } | null = null
  await applyPaidTransition(
    session,
    async (orderId, update) => {
      const { data, error } = await supabaseAdmin
        .from('orders')
        .update(update)
        .eq('id', orderId)
        .eq('status', 'pending')
        .select('id, user_id')
      if (error) console.error('Paid transition failed', orderId, error)
      flipped = data?.[0] ?? null
    },
    options,
  )
  const moved = flipped as { id: string; user_id: string | null } | null
  if (moved) after(() => sendReceivedEmail(moved.id, moved.user_id))
}
