import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { effectiveOrderMode } from '@/lib/order-mode'
import { checkStoreStatus, BusinessHours, Holiday } from '@/lib/store-status'

export const dynamic = 'force-dynamic'

export async function GET() {
  const { data, error } = await supabaseAdmin
    .from('store_settings')
    .select('is_open, prep_time_minutes, is_accepting_orders, order_mode, contact_email, contact_phone, store_address, business_hours, holidays, show_vat, vat_rate, vat_number, logo_url, maintenance_mode, maintenance_message, maintenance_eta')
    .eq('id', 1)
    .single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const orderMode = effectiveOrderMode(data)
  const status = checkStoreStatus(
    orderMode !== 'disabled',
    data.business_hours as BusinessHours | null,
    data.holidays as Holiday[] | null,
  )

  return NextResponse.json({
    ...data,
    order_mode:          orderMode,
    is_accepting_orders: orderMode !== 'disabled',
    is_open:         status.isOpen,   // override raw is_open with computed value
    isCurrentlyOpen: status.isOpen,
    closedUntil:     status.closedUntil,
    closedReason:    status.reason,
    openUntil:       status.openUntil,
  })
}
