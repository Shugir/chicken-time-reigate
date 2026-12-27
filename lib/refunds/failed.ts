// Refunds Stripe accepted and then failed: the money came back to the shop and the customer is
// still owed it. Shown on the Dashboard and in Refunds until staff mark the customer as repaid.

import { supabaseAdmin } from '@/lib/supabase-admin'

export interface FailedRow {
  id: string
  amount_pence: number
  created_at: string
  /** The order, with every refund on it. */
  orders: { refunds: { amount_pence: number; status: string; created_at: string }[] } | null
}

/**
 * What has been refunded on the order since. Shown so nobody repays a customer twice. It does
 * not clear the alert by itself, because it may have been for something else.
 */
export const refundedSince = (row: FailedRow): number =>
  (row.orders?.refunds ?? [])
    .filter((r) => r.status === 'succeeded' && Date.parse(r.created_at) > Date.parse(row.created_at))
    .reduce((sum, r) => sum + r.amount_pence, 0)

/** Newest first. One without a Stripe id was refused at once, and staff were told then. Throws when they cannot be read. */
export async function failedRefunds() {
  const { data, error } = await supabaseAdmin
    .from('refunds')
    .select('id, order_id, amount_pence, refund_type, status, reason, note, issued_by_email, stripe_refund_id, error, created_at, orders ( short_ref, customer_name, customer_email, refunds ( amount_pence, status, created_at ) )')
    .eq('status', 'failed')
    .is('settled_at', null)
    .not('stripe_refund_id', 'is', null)
    .order('created_at', { ascending: false })
  if (error) throw new Error(error.message)
  return ((data ?? []) as unknown as FailedRow[]).map((row) => ({ ...row, refunded_since_pence: refundedSince(row) }))
}
