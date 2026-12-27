import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { getUserPermissions, hasPermission } from '@/lib/get-user-permissions'
import { ABANDONED_STATUS, NEEDS_DRIVER, countPipeline, isPaidSale, windowMoney, type ProcessedRefund } from '@/lib/admin/pipeline'
import { failedRefunds } from '@/lib/refunds/failed'
import { addDays, londonDayStartIso, londonToday } from '@/lib/reports/periods'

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


export async function GET() {
  // The menu manager renders the same metric tiles at the top of its page.
  const perms = await getUserPermissions()
  if (!perms || !(hasPermission(perms, 'Dashboard') || hasPermission(perms, 'MenuManager'))) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  // Days are UK shop days (Europe/London), the same as Reports.
  const todayYmd       = londonToday(new Date())
  const weekDays       = Array.from({ length: 7 }, (_, i) => addDays(todayYmd, i - 6))
  const todayStart     = londonDayStartIso(todayYmd)
  const tomorrowStart  = londonDayStartIso(addDays(todayYmd, 1))
  const yesterdayStart = londonDayStartIso(addDays(todayYmd, -1))
  const weekStart      = londonDayStartIso(weekDays[0])

  const [todayRes, yesterdayRes, weekRes, promoRes, driverRes, recentRes, awaitingRes, needsDriverRes, refundsRes, failedRefundCount] = await Promise.all([
    supabaseAdmin
      .from('orders')
      .select('id, status, order_type, total_amount, refunded_amount, stripe_payment_intent_id, accepted_at, driver_id, created_at, order_items(item_name, quantity, unit_price)')
      .gte('created_at', todayStart),
    supabaseAdmin
      .from('orders')
      .select('id, status, total_amount, refunded_amount, stripe_payment_intent_id, accepted_at')
      .gte('created_at', yesterdayStart)
      .lt('created_at', todayStart),
    supabaseAdmin
      .from('orders')
      .select('id, status, total_amount, refunded_amount, stripe_payment_intent_id, accepted_at, created_at')
      .gte('created_at', weekStart),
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
    // Refunds count on the day they were processed (Stripe payout basis), like Reports.
    supabaseAdmin
      .from('refunds')
      .select('amount_pence, created_at, orders ( created_at )')
      .eq('status', 'succeeded')
      .gte('created_at', weekStart),
    // Whatever day they were issued: the customer is owed until someone acts.
    hasPermission(perms, 'Refunds')
      ? failedRefunds().then((rows) => rows.length, (err) => { console.error('Failed refunds not counted', err); return 0 })
      : 0,
  ])

  const today     = (todayRes.data ?? []) as OrderRow[]
  const yesterday = (yesterdayRes.data ?? []) as OrderRow[]
  const week      = (weekRes.data ?? []) as OrderRow[]
  const refunds   = (refundsRes.data ?? []) as unknown as ProcessedRefund[]
  const money = (rows: OrderRow[], from: string, to: string) =>
    windowMoney(rows.map((o) => ({ ...o, created_at: o.created_at ?? from })), refunds, from, to)
  const drivers   = driverRes.data ?? []

  // Net sales (inc. VAT), the shared rule (lib/admin/pipeline windowMoney): paid sales placed
  // that day less refunds processed that day. Same figures as Reports and Analytics.
  const todayPlaced        = today.filter((o) => o.status !== ABANDONED_STATUS)
  const todayConfirmed     = today.filter(isPaidSale)
  const yesterdayConfirmed = yesterday.filter(isPaidSale)
  const todayMoney         = money(today, todayStart, tomorrowStart)
  const yesterdayMoney     = money(yesterday, yesterdayStart, todayStart)
  const avgOrderValue      = todayMoney.orders > 0 ? todayMoney.gross / todayMoney.orders / 100 : 0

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
  const week_trend = weekDays.map((date) => {
    const m = money(week, londonDayStartIso(date), londonDayStartIso(addDays(date, 1)))
    return { date, revenue: m.net / 100, orders: m.orders }
  })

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
    revenue_today:          todayMoney.net / 100,
    gross_today:            todayMoney.gross / 100,
    revenue_yesterday:      yesterdayMoney.net / 100,
    refunded_today:         todayMoney.refunds / 100,
    refunded_today_earlier: todayMoney.earlierRefunds / 100,
    orders_today:           todayPlaced.length,
    orders_today_confirmed: todayConfirmed.length,
    orders_yesterday:       yesterdayConfirmed.length,
    avg_order_value:        Math.round(avgOrderValue * 100) / 100,
    active_promotions:      promoRes.count ?? 0,
    pipeline,
    unassigned_deliveries:  unassignedDeliveries,
    failed_refunds:         failedRefundCount,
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
