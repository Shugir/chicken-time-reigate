import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { getUserPermissions, hasPermission } from '@/lib/get-user-permissions'
import { ABANDONED_STATUS, NEEDS_DRIVER, countPipeline, isMoneyTaken } from '@/lib/admin/pipeline'
import { netOf } from '@/lib/refunds/refund-math'

export const dynamic = 'force-dynamic'

type OrderRow = {
  id: string
  status: string
  order_type: string | null
  total_amount: number
  refunded_amount?: number | string | null
  stripe_payment_intent_id?: string | null
  accepted_at?: string | null
  driver_id?: string | null
  created_at?: string
  order_items?: { item_name: string | null; quantity: number; unit_price: number }[]
}

function startOfDay(base: Date): Date {
  const d = new Date(base)
  d.setHours(0, 0, 0, 0)
  return d
}

export async function GET() {
  // The menu manager renders the same metric tiles at the top of its page.
  const perms = await getUserPermissions()
  if (!perms || !(hasPermission(perms, 'Dashboard') || hasPermission(perms, 'MenuManager'))) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const now = new Date()
  const todayStart     = startOfDay(now)
  const yesterdayStart = startOfDay(new Date(todayStart.getTime() - 86_400_000))
  const weekStart      = startOfDay(new Date(todayStart.getTime() - 6 * 86_400_000))

  const [todayRes, yesterdayRes, weekRes, promoRes, driverRes, recentRes, awaitingRes, needsDriverRes] = await Promise.all([
    supabaseAdmin
      .from('orders')
      .select('id, status, order_type, total_amount, refunded_amount, stripe_payment_intent_id, accepted_at, driver_id, created_at, order_items(item_name, quantity, unit_price)')
      .gte('created_at', todayStart.toISOString()),
    supabaseAdmin
      .from('orders')
      .select('id, status, total_amount, refunded_amount, stripe_payment_intent_id, accepted_at')
      .gte('created_at', yesterdayStart.toISOString())
      .lt('created_at', todayStart.toISOString()),
    supabaseAdmin
      .from('orders')
      .select('id, status, total_amount, refunded_amount, stripe_payment_intent_id, accepted_at, created_at')
      .gte('created_at', weekStart.toISOString()),
    supabaseAdmin
      .from('promotions')
      .select('id', { count: 'exact', head: true })
      .eq('is_active', true),
    supabaseAdmin
      .from('drivers')
      .select('id, status, is_active')
      .eq('is_active', true),
    // Abandoned checkouts are not orders, so they never appear in the recent list.
    supabaseAdmin
      .from('orders')
      .select('id, status, order_type, total_amount, refunded_amount, refund_status, created_at, customer_name, order_items(item_name, quantity)')
      .neq('status', ABANDONED_STATUS)
      .order('created_at', { ascending: false })
      .limit(8),
    // Every order still awaiting the shop, whatever day it was placed. "To accept" is a
    // work queue, not a daily metric: an order placed at 23:59 must not vanish at midnight.
    supabaseAdmin
      .from('orders')
      .select('id, status')
      .eq('status', 'pending_approval'),
    // Exactly the Dispatch inbox, whatever day the order was placed.
    supabaseAdmin
      .from('orders')
      .select('id', { count: 'exact', head: true })
      .is('driver_id', null)
      .eq('status', NEEDS_DRIVER.status)
      .eq('order_type', NEEDS_DRIVER.order_type),
  ])

  const today     = (todayRes.data ?? []) as OrderRow[]
  const yesterday = (yesterdayRes.data ?? []) as OrderRow[]
  const week      = (weekRes.data ?? []) as OrderRow[]
  const drivers   = driverRes.data ?? []

  // Revenue is money actually taken (same rule as Analytics): no abandoned checkouts,
  // no cards still awaiting the shop, no rejected orders whose hold was released.
  const todayPlaced        = today.filter((o) => o.status !== ABANDONED_STATUS)
  const todayConfirmed     = today.filter(isMoneyTaken)
  const yesterdayConfirmed = yesterday.filter(isMoneyTaken)

  // Net of refunds: a refunded £16 order is £0 of revenue, a £2.50 goodwill refund takes £2.50 off.
  const revenueToday     = todayConfirmed.reduce((s, o) => s + netOf(o), 0)
  const revenueYesterday = yesterdayConfirmed.reduce((s, o) => s + netOf(o), 0)
  const refundedToday    = todayConfirmed.reduce((s, o) => s + Number(o.refunded_amount ?? 0), 0)
  const avgOrderValue    = todayConfirmed.length > 0 ? revenueToday / todayConfirmed.length : 0

  // ── Live pipeline (today) ──────────────────────────────────────────────────
  // Shared with the Kitchen Display: only `pending_approval` is waiting on a human.
  // That one counter comes from the whole queue, so it survives midnight.
  const pipeline = countPipeline(today)
  pipeline.pending_approval = (awaitingRes.data ?? []).length

  const unassignedDeliveries = needsDriverRes.count ?? 0

  // ── Fleet ──────────────────────────────────────────────────────────────────
  const onShift      = drivers.filter((d) => d.status === 'available' || d.status === 'on_delivery')
  const availableNow = onShift.filter((d) => d.status === 'available').length
  const onDelivery   = onShift.length - availableNow

  // ── Last 7 days, zero-filled ───────────────────────────────────────────────
  const trendMap = new Map<string, { revenue: number; orders: number }>()
  for (let i = 0; i < 7; i++) {
    const d = new Date(weekStart)
    d.setDate(d.getDate() + i)
    trendMap.set(d.toISOString().slice(0, 10), { revenue: 0, orders: 0 })
  }
  for (const o of week) {
    if (!isMoneyTaken(o) || !o.created_at) continue
    const bucket = trendMap.get(o.created_at.slice(0, 10))
    if (!bucket) continue
    bucket.revenue += netOf(o)
    bucket.orders  += 1
  }
  const week_trend = Array.from(trendMap.entries()).map(([date, v]) => ({
    date,
    revenue: Math.round(v.revenue * 100) / 100,
    orders:  v.orders,
  }))

  // ── Top sellers today ──────────────────────────────────────────────────────
  const itemMap = new Map<string, { quantity: number; revenue: number }>()
  for (const o of todayConfirmed) {
    for (const item of o.order_items ?? []) {
      const name = item.item_name ?? 'Unknown'
      const rev  = Number(item.unit_price) * item.quantity
      const cur  = itemMap.get(name)
      if (cur) {
        cur.quantity += item.quantity
        cur.revenue  += rev
      } else {
        itemMap.set(name, { quantity: item.quantity, revenue: rev })
      }
    }
  }
  const top_items_today = Array.from(itemMap.entries())
    .map(([name, v]) => ({ name, quantity: v.quantity, revenue: Math.round(v.revenue * 100) / 100 }))
    .sort((a, b) => b.quantity - a.quantity)
    .slice(0, 5)

  return NextResponse.json({
    revenue_today:          Math.round(revenueToday * 100) / 100,
    revenue_yesterday:      Math.round(revenueYesterday * 100) / 100,
    refunded_today:         Math.round(refundedToday * 100) / 100,
    orders_today:           todayPlaced.length,
    orders_today_confirmed: todayConfirmed.length,
    orders_yesterday:       yesterdayConfirmed.length,
    avg_order_value:        Math.round(avgOrderValue * 100) / 100,
    active_promotions:      promoRes.count ?? 0,
    pipeline,
    unassigned_deliveries:  unassignedDeliveries,
    drivers_online:         onShift.length,
    drivers_available:      availableNow,
    drivers_on_delivery:    onDelivery,
    week_trend,
    top_items_today,
    recent_orders: (recentRes.data ?? []).map((o) => ({
      ...o,
      order_type: o.order_type ?? 'delivery',
    })),
  })
}
