import { NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { NEEDS_DRIVER } from '@/lib/admin/pipeline'
import { updateFromDispatch } from '@/lib/orders/transitions'
import { ordersWithVoucher } from '@/lib/vouchers/lifecycle'

export const dynamic = 'force-dynamic'

async function getAdminUser() {
  const cookieStore = await cookies()
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { cookies: { getAll: () => cookieStore.getAll(), setAll: () => { } } },
  )
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const { data: perms } = await supabaseAdmin
    .from('staff_permissions')
    .select('role, permissions')
    .eq('email', user.email!)
    .maybeSingle()
  const ok = perms?.role === 'owner' || (perms?.permissions ?? []).includes('Fleet')
  return ok ? user : null
}

const ORDER_FIELDS = `
  id, customer_name, customer_phone, customer_notes,
  delivery_address, delivery_postcode, total_amount, delivery_fee, applied_deals, created_at,
  status, driver_id, stop_sequence, delivery_status, driver_notes, return_reason, order_type,
  refused_by_driver_id, refused_reason, refused_at,
  order_items(id, item_name, quantity, unit_price, extras, removals, spicy_level, additions, notes, deal_id, deal_instance, deal_unit_price)
`

export async function GET() {
  const user = await getAdminUser()
  if (!user) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const [{ data: unassigned }, { data: drivers }, { data: assigned }, { data: returned }, { data: pickup_ready }] = await Promise.all([
    supabaseAdmin
      .from('orders')
      .select(ORDER_FIELDS)
      .is('driver_id', null)
      .eq('status', NEEDS_DRIVER.status)
      .eq('order_type', NEEDS_DRIVER.order_type)
      .order('created_at', { ascending: true }),

    supabaseAdmin
      .from('drivers')
      .select('id, name, status, phone')
      .eq('is_active', true)
      .order('name', { ascending: true }),

    supabaseAdmin
      .from('orders')
      .select(ORDER_FIELDS)
      .not('driver_id', 'is', null)
      .eq('delivery_status', 'out_for_delivery')
      .order('stop_sequence', { ascending: true }),

    supabaseAdmin
      .from('orders')
      .select(ORDER_FIELDS)
      .eq('status', 'returned')
      .order('created_at', { ascending: true }),

    supabaseAdmin
      .from('orders')
      .select(ORDER_FIELDS)
      .eq('status', 'ready')
      .eq('order_type', 'pickup')
      .order('created_at', { ascending: true }),
  ])

  // Only a returned order can be cancelled from the board, so only those need the flag.
  const withVoucher = await ordersWithVoucher((returned ?? []).map((o) => o.id))
  const returnedOrders = (returned ?? []).map((o) => ({ ...o, has_voucher: withVoucher.has(o.id) }))

  const driverMap = (drivers ?? []).map((d) => ({
    ...d,
    orders: (assigned ?? [])
      .filter((o) => o.driver_id === d.id)
      .sort((a, b) => (a.stop_sequence ?? 1) - (b.stop_sequence ?? 1)),
  }))

  return NextResponse.json({ unassigned: unassigned ?? [], drivers: driverMap, returned: returnedOrders, pickup_ready: pickup_ready ?? [] })
}

export async function PATCH(req: NextRequest) {
  const user = await getAdminUser()
  if (!user) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  return updateFromDispatch(await req.json())
}
