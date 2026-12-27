import { NextRequest, NextResponse } from 'next/server'
import { getUserPermissions, hasPermission } from '@/lib/get-user-permissions'
import { ORDERS_DISPATCH_PERMISSION, ORDERS_PERMISSION } from '@/lib/staff/promote'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { ORDER_VIEWS } from '@/lib/orders/workflow'
import { ordersWithVoucher } from '@/lib/vouchers/lifecycle'
import { buildQuery, normalise } from '../receipts/query'

export const dynamic = 'force-dynamic'

const PER_PAGE = 50

/** Orders for Order Management > Orders, newest first, plus the active drivers for staff who may assign them. */
export async function GET(req: NextRequest) {
  const perms = await getUserPermissions()
  if (!perms) return NextResponse.json({ error: 'Sign in as staff' }, { status: 401 })
  if (!hasPermission(perms, ORDERS_PERMISSION)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const sp = req.nextUrl.searchParams
  const view = ORDER_VIEWS.find((v) => v.key === sp.get('view')) ?? ORDER_VIEWS[0]
  const page = Math.max(1, parseInt(sp.get('page') ?? '1', 10) || 1)
  const search = new URLSearchParams({ q: sp.get('q') ?? '', status: view.statuses.join(',') })

  const [orders, drivers] = await Promise.all([
    buildQuery(search, 'exact').range((page - 1) * PER_PAGE, page * PER_PAGE - 1),
    hasPermission(perms, ORDERS_DISPATCH_PERMISSION)
      ? supabaseAdmin.from('drivers').select('id, name, status').eq('is_active', true).order('name')
      : { data: [], error: null },
  ])
  const error = orders.error ?? drivers.error
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const rows = normalise((orders.data ?? []) as Record<string, unknown>[])
  const withVoucher = await ordersWithVoucher(rows.map((o) => o.id))
  const total = orders.count ?? 0
  return NextResponse.json({
    orders: rows.map((o) => ({ ...o, has_voucher: withVoucher.has(o.id) })),
    drivers: drivers.data ?? [],
    total,
    page,
    pages: Math.max(1, Math.ceil(total / PER_PAGE)),
  })
}
