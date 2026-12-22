// What happens to a voucher after checkout: spent, freed, or given back. Every call is
// idempotent in the database, so webhook retries and double clicks are safe.

import { supabaseAdmin } from '@/lib/supabase-admin'
import { paymentIntentIdOf, type PaidSession } from '@/lib/kitchen/webhook-transition'

/**
 * Checkout Sessions carry this metadata key only when a voucher was held for them, so an
 * order without a voucher never touches the voucher tables.
 */
export const VOUCHER_METADATA_KEY = 'voucher'

const voucherOrderOf = (metadata: Record<string, string> | null | undefined): string | null =>
  metadata?.[VOUCHER_METADATA_KEY] ? (metadata.orderId ?? null) : null

/**
 * The customer finished paying (or the card was authorised, under manual capture): spend
 * the voucher. False means it could not be recorded and the caller should have it retried.
 */
export async function commitVoucherForSession(session: PaidSession): Promise<boolean> {
  const orderId = voucherOrderOf(session.metadata)
  if (!orderId) return true
  const { error } = await supabaseAdmin.rpc('commit_voucher', {
    p_order_id: orderId, p_payment_intent_id: paymentIntentIdOf(session),
  })
  if (error) console.error('Voucher commit failed', orderId, error)
  return !error
}

/** The Checkout Session expired unpaid: free the voucher straight away. */
export async function releaseVoucherForSession(session: Pick<PaidSession, 'metadata'>): Promise<boolean> {
  const orderId = voucherOrderOf(session.metadata)
  return orderId ? releaseVoucher(orderId) : true
}

export async function releaseVoucher(orderId: string): Promise<boolean> {
  const { error } = await supabaseAdmin.rpc('release_voucher', { p_order_id: orderId })
  if (error) console.error('Voucher release failed', orderId, error)
  return !error
}

/**
 * The shop cancelled the order: give the voucher back unless staff opted out. Returns
 * whether one was given back. Never throws, because the cancellation has already happened.
 */
export async function reinstateVoucherOnCancel(orderId: string, reinstate: unknown): Promise<boolean> {
  if (reinstate === false) return false
  const { data, error } = await supabaseAdmin.rpc('reinstate_voucher', { p_order_id: orderId })
  if (error) {
    console.error('Voucher reinstate failed', orderId, error)
    return false
  }
  return Boolean((data as { id?: string } | null)?.id)
}
