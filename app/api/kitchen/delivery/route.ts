import { NextResponse } from 'next/server'
import { requireKitchen } from '@/lib/kitchen/require-kitchen'
import { supabaseAdmin } from '@/lib/supabase-admin'

export const dynamic = 'force-dynamic'

export async function GET() {
  const denied = await requireKitchen()
  if (denied) return denied

  const { data, error } = await supabaseAdmin
    .from('orders')
    .select(`
      id, status, delivery_status, failure_reason, total_amount, created_at,
      customer_name, customer_phone, delivery_address, delivery_postcode, customer_notes,
      driver_id,
      drivers!orders_driver_id_fkey(id, name, phone),
      order_items(id, item_name, quantity, unit_price, extras, removals, spicy_level, additions, notes, deal_id, deal_instance, deal_unit_price)
    `)
    .eq('delivery_status', 'out_for_delivery')
    .order('created_at', { ascending: false })

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json(data ?? [])
}
