import { NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { pingDrivers } from '@/lib/driver/assignment-ping'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { buildDispatchActionUpdate } from '@/lib/order-status'
import { NEEDS_DRIVER } from '@/lib/admin/pipeline'
import { pushForOrderUpdate } from '@/lib/pwa/web-push'
import { ordersWithVoucher, reinstateVoucherOnCancel } from '@/lib/vouchers/lifecycle'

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

// Recompute a driver's status from their live workload: any order still
// out_for_delivery → on_delivery, otherwise free them (available).
async function syncDriverStatus(driverId: string | null) {
  if (!driverId) return
  const { count } = await supabaseAdmin
    .from('orders')
    .select('id', { count: 'exact', head: true })
    .eq('driver_id', driverId)
    .eq('delivery_status', 'out_for_delivery')
  await supabaseAdmin
    .from('drivers')
    .update({ status: (count ?? 0) > 0 ? 'on_delivery' : 'available' })
    .eq('id', driverId)
}

export async function PATCH(req: NextRequest) {
  const user = await getAdminUser()
  if (!user) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const body = await req.json()
  const { order_id, driver_id, stop_sequence, action, failure_reason, driver_notes, reinstate_voucher } = body as {
    order_id: string
    driver_id?: string | null
    stop_sequence?: number
    action?: 'delivered' | 'failed' | 'send_back' | 'remake' | 'cancel' | 'hold'
    failure_reason?: string
    driver_notes?: string
    /** With `cancel`: false keeps the customer's voucher spent. Absent means give it back. */
    reinstate_voucher?: boolean
  }

  if (!order_id) return NextResponse.json({ error: 'order_id required' }, { status: 400 })

  // Driver currently on this order — needed to free them on unassign/complete
  const { data: prevOrder } = await supabaseAdmin
    .from('orders')
    .select('driver_id')
    .eq('id', order_id)
    .maybeSingle()
  const prevDriverId: string | null = prevOrder?.driver_id ?? null

  const update: Record<string, unknown> = {}

  // ── Action shortcuts ──────────────────────────────────────────────────────
  if (action) {
    Object.assign(update, buildDispatchActionUpdate(action, failure_reason))
  }

  // ── Driver note ───────────────────────────────────────────────────────────
  if (typeof driver_notes !== 'undefined') {
    update.driver_notes = driver_notes
  }

  // ── Driver assignment ─────────────────────────────────────────────────────
  if (typeof driver_id !== 'undefined' && !action) {
    update.driver_id = driver_id ?? null
    if (driver_id) {
      update.delivery_status = 'out_for_delivery'
      update.status = 'dispatched'
      if (typeof stop_sequence === 'undefined') {
        const { data: existing } = await supabaseAdmin
          .from('orders')
          .select('stop_sequence')
          .eq('driver_id', driver_id)
          .eq('delivery_status', 'out_for_delivery')
          .neq('id', order_id)
          .order('stop_sequence', { ascending: false })
          .limit(1)
        update.stop_sequence = existing && existing.length > 0
          ? existing[0].stop_sequence + 1
          : 1
      }
    } else {
      update.delivery_status = null
      update.status = 'ready'
      update.stop_sequence = 1
    }
  }

  // ── Stop sequence (with conflict resolution) ──────────────────────────────
  if (typeof stop_sequence !== 'undefined' && stop_sequence !== null && !action) {
    let resolvedDriverId: string | null =
      typeof driver_id !== 'undefined' ? driver_id ?? null : null

    if (!resolvedDriverId) {
      const { data: current } = await supabaseAdmin
        .from('orders')
        .select('driver_id')
        .eq('id', order_id)
        .maybeSingle()
      resolvedDriverId = current?.driver_id ?? null
    }

    if (resolvedDriverId) {
      const { data: conflict } = await supabaseAdmin
        .from('orders')
        .select('id')
        .eq('driver_id', resolvedDriverId)
        .eq('stop_sequence', stop_sequence)
        .eq('delivery_status', 'out_for_delivery')
        .neq('id', order_id)
        .maybeSingle()

      if (conflict) {
        await supabaseAdmin
          .from('orders')
          .update({ stop_sequence: stop_sequence + 1 })
          .eq('id', conflict.id)
      }
    }

    update.stop_sequence = stop_sequence
  }

  if (Object.keys(update).length === 0) {
    return NextResponse.json({ error: 'Nothing to update' }, { status: 400 })
  }

  const { error } = await supabaseAdmin
    .from('orders')
    .update(update)
    .eq('id', order_id)

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // Keep drivers.status in sync so freed drivers no longer show "on delivery"
  const affected = new Set<string>()
  if (prevDriverId) affected.add(prevDriverId)
  if (typeof driver_id === 'string' && driver_id) affected.add(driver_id)
  await Promise.all([...affected].map(syncDriverStatus))
  await pingDrivers(affected)
  // Driver and customer push alerts: after the response, never failing this update.
  pushForOrderUpdate(order_id, update, prevDriverId)

  const voucher_reinstated = action === 'cancel' && await reinstateVoucherOnCancel(order_id, reinstate_voucher)

  // No customer email here: the only customer email is the one sent when the
  // kitchen accepts the order (lib/checkout/confirmation-email.ts).
  return NextResponse.json({ success: true, ...(action === 'cancel' && { voucher_reinstated }) })
}
