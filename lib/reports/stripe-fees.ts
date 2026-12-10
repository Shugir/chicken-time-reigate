// The real fee Stripe kept on an order, read from the charge's balance transaction.
// Never estimated: no balance transaction means no fee is recorded.

import { supabaseAdmin } from '@/lib/supabase-admin'
import { retrievePaymentFee } from '@/lib/kitchen/stripe-adapter'

export interface StripeFee {
  feePence: number
  netPence: number
  balanceTxId: string
}

/** A PaymentIntent retrieved with expand: ['latest_charge.balance_transaction']. */
export interface IntentWithBalanceTx {
  latest_charge?: string | null | {
    balance_transaction?: string | null | { id: string; fee: number; net: number }
  }
}

/** The fee, or null when the charge is missing, uncaptured or not expanded. */
export function feeFromIntent(intent: IntentWithBalanceTx | null | undefined): StripeFee | null {
  const charge = intent?.latest_charge
  if (!charge || typeof charge !== 'object') return null
  const tx = charge.balance_transaction
  if (!tx || typeof tx !== 'object') return null
  if (!Number.isInteger(tx.fee) || !Number.isInteger(tx.net)) return null
  return { feePence: tx.fee, netPence: tx.net, balanceTxId: tx.id }
}

export const feeColumns = (fee: StripeFee, now = new Date()) => ({
  stripe_fee_pence: fee.feePence,
  stripe_net_pence: fee.netPence,
  stripe_balance_tx_id: fee.balanceTxId,
  stripe_fee_synced_at: now.toISOString(),
})

/**
 * Looks up and stores one order's fee. Returns whether a fee was saved. Throws only on
 * Stripe or database errors, so callers decide whether a failure matters.
 */
export async function syncOrderFee(orderId: string, paymentIntentId: string): Promise<boolean> {
  const fee = feeFromIntent(await retrievePaymentFee(paymentIntentId))
  if (!fee) return false
  const { error } = await supabaseAdmin.from('orders').update(feeColumns(fee)).eq('id', orderId)
  if (error) throw new Error(error.message)
  return true
}

/**
 * After a capture: record the fee, never fail the caller. A miss here is filled in
 * later by POST /api/admin/reports/sync-stripe-fees.
 */
export async function recordStripeFee(orderId: string, paymentIntentId: string | null | undefined): Promise<void> {
  if (!paymentIntentId) return
  try {
    await syncOrderFee(orderId, paymentIntentId)
  } catch (err) {
    console.error('Stripe fee lookup failed; sync later from Reports', orderId, err)
  }
}
