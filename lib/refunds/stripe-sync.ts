// Records a refund Stripe tells us about, wherever it was made, and settles its points and
// voucher the same way the Refunds page does.

import { KITCHEN_REJECT_SOURCE, orderIdOfPayment, retrieveStripeRefund } from '@/lib/kitchen/stripe-adapter'
import { giveBackPoints, takeBackPoints } from '@/lib/loyalty/award'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { reinstateVoucherOnFullRefund } from '@/lib/vouchers/lifecycle'

const words = (code: string) => code.replaceAll('_', ' ')

/**
 * Stripe may deliver events late, twice or out of order, so the refund is read back from Stripe
 * and the event only says which one to read. Every step is safe to repeat. False means something
 * did not finish and the event should be delivered again.
 *
 * `isNew` is true for refund.created. Only then are points taken: Stripe also updates a refund
 * days later, and by then the balance holds points from other orders.
 */
export async function syncStripeRefund(refundId: string, isNew: boolean): Promise<boolean> {
  try {
    const refund = await retrieveStripeRefund(refundId)
    // Stripe also makes a refund when an uncaptured card hold is released. No money was taken.
    if (!refund.paymentIntentId || refund.receivedPence === 0) return true

    const { data: order, error } = await supabaseAdmin
      .from('orders').select('id').eq('stripe_payment_intent_id', refund.paymentIntentId).limit(1).maybeSingle()
    if (error) throw new Error(error.message)
    const orderId: string | null = order?.id ?? (await orderIdOfPayment(refund.paymentIntentId))
    if (!orderId) {
      console.error('Stripe refund belongs to no order', refund.id, refund.paymentIntentId)
      return true
    }

    const failed = refund.status === 'failed' || refund.status === 'canceled'
    const byKitchen = refund.metadata.source === KITCHEN_REJECT_SOURCE
    const { data, error: recordError } = await supabaseAdmin.rpc('record_stripe_refund', {
      p_order_id: orderId,
      p_stripe_refund_id: refund.id,
      p_key: refund.metadata.refund_key ?? null,
      p_amount_pence: refund.amountPence,
      // As on the Refunds page: a refund Stripe is still processing counts as made.
      p_status: failed ? 'failed' : 'succeeded',
      p_error: failed ? `Stripe refund ${refund.status}${refund.failureReason ? `: ${words(refund.failureReason)}` : ''}` : null,
      p_reason: byKitchen ? 'Order cancelled' : 'Refunded in Stripe',
      p_note: refund.reason ? `Stripe reason: ${words(refund.reason)}` : null,
      p_issued_by: byKitchen ? 'Kitchen' : 'Stripe dashboard',
      p_created_at: refund.createdAt,
    })
    if (recordError?.message.includes('RF404')) {
      // The order has been deleted. Trying again would never find it.
      console.error('Stripe refund belongs to a deleted order', refund.id, orderId)
      return true
    }
    if (recordError) throw new Error(recordError.message)

    const row = data as { id: string; status: string }
    // The voucher is not taken away again: the customer may already have used it.
    if (row.status === 'failed') return giveBackPoints(row.id)

    const points = !isNew || (await takeBackPoints(orderId, row.id))
    // A kitchen reject has its own "give the voucher back" choice: see rejectOrder.
    const voucher = byKitchen || (await reinstateVoucherOnFullRefund(orderId))
    return points && voucher
  } catch (err) {
    console.error('Stripe refund could not be recorded', refundId, err)
    return false
  }
}
