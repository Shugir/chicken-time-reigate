import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { getUserPermissions, hasPermission } from '@/lib/get-user-permissions'
import { receiptSlip } from '@/lib/escpos'
import { sendToPrinter } from '@/lib/printer'
import { vatDisplay } from '@/lib/vat'

export const dynamic = 'force-dynamic'

const ORDER_FIELDS = `
  id, order_type, customer_name, customer_phone, customer_notes,
  delivery_address, delivery_postcode, total_amount, delivery_fee, created_at, driver_id, applied_deals,
  order_items(id, item_name, quantity, unit_price, extras, removals, spicy_level, additions, notes, deal_id, deal_instance, deal_unit_price)
`

export async function POST(req: NextRequest) {
  // 1. Auth check — printing is driven from the dispatch board, which the
  // dispatch API already gates on Fleet.
  const perms = await getUserPermissions()
  if (!perms || !(hasPermission(perms, 'Fleet') || hasPermission(perms, 'DispatchController'))) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  // 2. Get order details
  const { orderId, printerIp = 'localhost' } = await req.json()
  if (!orderId) return NextResponse.json({ error: 'Order ID required' }, { status: 400 })

  const { data: order, error: orderErr } = await supabaseAdmin
    .from('orders')
    .select(ORDER_FIELDS)
    .eq('id', orderId)
    .single()

  if (orderErr || !order) {
    return NextResponse.json({ error: 'Order not found' }, { status: 404 })
  }

  // Get driver name if assigned
  let driverName = ''
  if (order.driver_id) {
    const { data: driver } = await supabaseAdmin
      .from('drivers')
      .select('name')
      .eq('id', order.driver_id)
      .single()
    driverName = driver?.name ?? ''
  }

  try {
    // 3. Generate ESC/POS buffer
    const { data: store } = await supabaseAdmin
      .from('store_settings').select('contact_phone, show_vat, vat_rate, vat_number').eq('id', 1).maybeSingle()
    const buffer = Buffer.from(receiptSlip(order, { driverName, phone: store?.contact_phone, vat: vatDisplay(store) }), 'latin1')

    // 4. Send to printer (troubleshoot with localhost/escpresso)
    await sendToPrinter(buffer, printerIp, 9100)

    return NextResponse.json({ success: true })
  } catch (err) {
    console.error('Print error:', err)
    return NextResponse.json({
      error: 'Printer unreachable. Ensure escpresso is running on ' + printerIp + ':9100',
      details: err instanceof Error ? err.message : String(err),
    }, { status: 502 })
  }
}
