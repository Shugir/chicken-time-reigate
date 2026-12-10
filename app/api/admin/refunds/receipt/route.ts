import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { getUserPermissions, hasPermission } from '@/lib/get-user-permissions'
import { buildRefundReceipt, type ReceiptOrderRow, type ReceiptRefundRow } from '@/lib/refunds/refund-receipt'

export const dynamic = 'force-dynamic'

/** GET ?id=<refund id> → the data for one printable refund receipt. Refunds or Receipts staff. */
export async function GET(request: NextRequest) {
  const perms = await getUserPermissions()
  if (!perms) return NextResponse.json({ error: 'Sign in as staff' }, { status: 401 })
  if (!hasPermission(perms, 'Refunds') && !hasPermission(perms, 'Receipts')) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }
  const id = request.nextUrl.searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })

  const { data: refund, error } = await supabaseAdmin
    .from('refunds')
    .select('id, order_id, amount_pence, refund_type, status, refunded_items_json, reason, note, issued_by_email, stripe_refund_id, created_at')
    .eq('id', id)
    .maybeSingle<ReceiptRefundRow & { order_id: string }>()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!refund) return NextResponse.json({ error: 'Refund not found.' }, { status: 404 })
  if (refund.status !== 'succeeded') return NextResponse.json({ error: 'Only completed refunds have a receipt.' }, { status: 409 })

  const [{ data: order, error: orderError }, { data: siblings }, { data: store }] = await Promise.all([
    supabaseAdmin.from('orders')
      .select('id, short_ref, customer_name, customer_email, customer_phone, total_amount, order_items ( id, item_name )')
      .eq('id', refund.order_id).maybeSingle<ReceiptOrderRow>(),
    supabaseAdmin.from('refunds').select('id, amount_pence, status, created_at').eq('order_id', refund.order_id),
    supabaseAdmin.from('store_settings').select('store_address, contact_phone, show_vat, vat_rate, vat_number').limit(1).maybeSingle(),
  ])
  if (orderError) return NextResponse.json({ error: orderError.message }, { status: 500 })
  if (!order) return NextResponse.json({ error: 'Order not found.' }, { status: 404 })

  return NextResponse.json({ receipt: buildRefundReceipt({ refund, order, siblings: siblings ?? [], store }) })
}
