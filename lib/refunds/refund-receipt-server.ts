import { supabaseAdmin } from '@/lib/supabase-admin'
import { buildRefundReceipt, type ReceiptOrderRow, type ReceiptRefundRow, type RefundReceiptData } from './refund-receipt'

export type RefundRow = ReceiptRefundRow & { order_id: string }
export const REFUND_COLUMNS =
  'id, order_id, amount_pence, refund_type, status, refunded_items_json, reason, note, issued_by_email, stripe_refund_id, created_at'

/** The printable receipt for a completed refund, or null when its order is gone. */
export async function loadRefundReceipt(refund: RefundRow): Promise<RefundReceiptData | null> {
  const [{ data: order, error }, { data: siblings, error: siblingsError }, { data: store }] = await Promise.all([
    supabaseAdmin.from('orders')
      .select('id, short_ref, customer_name, customer_email, customer_phone, total_amount, order_items ( id, item_name )')
      .eq('id', refund.order_id).maybeSingle<ReceiptOrderRow>(),
    supabaseAdmin.from('refunds').select('id, amount_pence, status, created_at').eq('order_id', refund.order_id),
    supabaseAdmin.from('store_settings').select('store_address, contact_phone, show_vat, vat_rate, vat_number').limit(1).maybeSingle(),
  ])
  if (error || siblingsError) throw new Error((error ?? siblingsError)!.message)
  return order && buildRefundReceipt({ refund, order, siblings: siblings ?? [], store })
}
