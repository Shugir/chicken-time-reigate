import { NextResponse } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { supabaseAdmin } from '@/lib/supabase-admin'
import {
  completedToday,
  shiftSummary,
  startOfLondonDay,
  type DriverActiveOrder,
  type DriverCompletedRow,
} from '@/lib/driver/view'

export const dynamic = 'force-dynamic'

/** Why a signed-in driver-permitted account still has no board. */
export type DriverDeniedReason = 'unlinked' | 'inactive'

/** What the route reads off `order_items`, matching /api/kitchen/orders field for field. */
const ITEM_FIELDS =
  'id, item_name, quantity, unit_price, extras, removals, spicy_level, additions, notes, deal_id, deal_instance, deal_unit_price'

export async function GET() {
  const cookieStore = await cookies()
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() { return cookieStore.getAll() },
        setAll() { },
      },
    },
  )

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  // Must have Driver permission in staff_permissions
  const { data: perms } = await supabaseAdmin
    .from('staff_permissions')
    .select('role, permissions')
    .eq('email', user.email!)
    .maybeSingle()

  const hasDriverPerm = perms?.role === 'owner' || (perms?.permissions ?? []).includes('Driver')
  if (!hasDriverPerm) return NextResponse.json({ error: 'Not a driver' }, { status: 403 })

  // Read the profile without the is_active filter first, so "no driver profile" and
  // "profile paused" are told apart. Both answer 403 — the board must not load either —
  // but the phone says which one it is, and why to call the manager.
  const { data: driver } = await supabaseAdmin
    .from('drivers')
    .select('id, name, is_active, per_delivery_wage')
    .eq('user_id', user.id)
    .maybeSingle()

  if (!driver) {
    return NextResponse.json({ error: 'Not a driver', reason: 'unlinked' satisfies DriverDeniedReason }, { status: 403 })
  }
  if (!driver.is_active) {
    return NextResponse.json({ error: 'Not a driver', reason: 'inactive' satisfies DriverDeniedReason }, { status: 403 })
  }

  // Ownership is enforced in the query: only this driver's own out-for-delivery stops.
  const [activeRes, completedRes] = await Promise.all([
    supabaseAdmin
      .from('orders')
      .select(`id, customer_name, customer_phone, delivery_address, delivery_postcode, customer_notes, driver_notes, total_amount, created_at, stop_sequence, applied_deals, order_items(${ITEM_FIELDS})`)
      .eq('delivery_status', 'out_for_delivery')
      .eq('driver_id', driver.id)
      .order('stop_sequence', { ascending: true }),
    supabaseAdmin
      .from('orders')
      .select('id, customer_name, delivery_address, delivery_postcode, delivery_status, updated_at, order_items(quantity)')
      // Same ownership rule as the active list; the day is applied in code so it uses the
      // restaurant's midnight rather than the server's.
      .eq('driver_id', driver.id)
      .eq('delivery_status', 'delivered')
      .order('updated_at', { ascending: false })
      .limit(200),
  ])

  const activeError = activeRes.error
  if (activeError) return NextResponse.json({ error: activeError.message }, { status: 500 })

  const active = (activeRes.data ?? []) as unknown as (DriverActiveOrder & { applied_deals?: unknown })[]

  // A deal's child rows carry only deal_id; its title is in orders.applied_deals. Read it
  // here, once, so the board can print "Variety Buckets" instead of "Deal".
  const dealNames: Record<string, string> = {}
  for (const order of active) {
    for (const deal of parseAppliedDeals(order.applied_deals)) {
      if (deal.id && deal.name) dealNames[deal.id] = deal.name
    }
  }

  const completed = completedToday((completedRes.data ?? []) as DriverCompletedRow[], startOfLondonDay(new Date()))

  // applied_deals is the server's bookkeeping for the titles above; the board does not
  // need it, so it is stripped rather than forwarded.
  const orders = active.map((order) => {
    const { applied_deals: _drop, ...rest } = order
    void _drop
    return rest
  })

  return NextResponse.json({
    orders,
    completedToday: completed,
    shiftSummary: shiftSummary(completed, driver.per_delivery_wage),
    dealNames,
    driver_id: driver.id,
    driver_name: driver.name,
  })
}

/** `orders.applied_deals` has changed shape over time; read only what is there. */
function parseAppliedDeals(value: unknown): { id: string | null; name: string | null }[] {
  if (!Array.isArray(value)) return []
  return value
    .filter((d): d is Record<string, unknown> => Boolean(d) && typeof d === 'object')
    .map((d) => ({ id: asString(d.deal_id ?? d.id), name: asString(d.name) }))
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}
