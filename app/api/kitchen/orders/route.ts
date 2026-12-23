import { NextResponse } from 'next/server'
import { requireKitchen } from '@/lib/kitchen/require-kitchen'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { ordersWithVoucher } from '@/lib/vouchers/lifecycle'

export const dynamic = 'force-dynamic'

export async function GET() {
  const denied = await requireKitchen()
  if (denied) return denied

  const { data, error } = await supabaseAdmin
    .from('orders')
    .select('id, status, total_amount, delivery_fee, applied_deals, created_at, customer_name, customer_phone, delivery_address, delivery_postcode, customer_notes, order_type, scheduled_for, rejection_reason, order_items(id, item_name, quantity, unit_price, extras, removals, spicy_level, additions, notes, deal_id, deal_instance, deal_unit_price)')
    // `pending` is an abandoned checkout whose card was never authorised, so it
    // stays out of the kitchen. `pending_approval` is a card that IS authorised
    // (manual capture) and is the one status staff must act on, so it is included.
    .in('status', ['pending_approval', 'preparing', 'ready', 'dispatched'])
    .order('created_at', { ascending: true })

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
  const withVoucher = await ordersWithVoucher(data.map((o) => o.id))
  return NextResponse.json(data.map((o) => ({ ...o, has_voucher: withVoucher.has(o.id) })))
}
