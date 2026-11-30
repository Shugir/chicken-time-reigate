import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url)
  const id    = searchParams.get('id')?.trim()
  const email = searchParams.get('email')?.trim().toLowerCase()

  if (!id) {
    return NextResponse.json({ error: 'Order ID is required' }, { status: 400 })
  }

  // Email optional: manual form lookups pass it as second factor.
  // UUID-based direct links (e.g. /track/[id]) skip email — 128-bit UUID is the token.
  let query = supabaseAdmin
    .from('orders')
    // `rejection_reason` and `accepted_at` are what let the customer see whether the
    // kitchen accepted, is still deciding, or declined — and why. Both are shop-written
    // and PII-free: a short reason for the customer, and a timestamp. Nothing internal
    // (staff id, notes, driver ids, Stripe ids) is selected here.
    .select('id, status, delivery_status, order_type, total_amount, scheduled_for, created_at, updated_at, accepted_at, rejection_reason, customer_name, delivery_address, customer_email, driver_id, applied_deals, order_items(id, item_name, quantity, unit_price, notes, deal_id, deal_instance, deal_unit_price)')
    .eq('id', id)

  if (email) {
    query = query.ilike('customer_email', email)
  }

  const { data: order, error } = await query.maybeSingle()

  if (error) return NextResponse.json({ error: 'Lookup failed' }, { status: 500 })
  if (!order) return NextResponse.json({ error: 'Order not found' }, { status: 404 })

  // Resolve driver name from drivers table if assigned
  let driver_name: string | null = null
  if (order.driver_id) {
    const { data: driver } = await supabaseAdmin
      .from('drivers')
      .select('name')
      .eq('id', order.driver_id)
      .maybeSingle()
    driver_name = driver?.name ?? null
  }

  // The customer's email is not part of the tracked order payload.
  const safeOrder = { ...order }
  delete (safeOrder as { customer_email?: string }).customer_email
  return NextResponse.json({ ...safeOrder, driver_name })
}
