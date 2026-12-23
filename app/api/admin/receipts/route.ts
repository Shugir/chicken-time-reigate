// app/api/admin/receipts/route.ts
import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { getUserPermissions, hasPermission } from '@/lib/get-user-permissions'
import type { AdminReceiptOrder, AdminReceiptRefund } from '@/components/admin/receipts/types'
import { toCsv } from './csv'

export const dynamic = 'force-dynamic'

/** The search text, without a leading # or the characters that mean something in a filter. */
const searchText = (sp: URLSearchParams) =>
  (sp.get('q')?.trim() ?? '').replace(/^#/, '').replace(/[%_(),*\\]/g, '')
const FULL_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

function buildQuery(sp: URLSearchParams) {
  const safeQ      = searchText(sp)
  const driverId   = sp.get('driver_id')?.trim() ?? ''
  const statuses   = sp.get('status')?.trim() ?? ''
  const dateFrom   = sp.get('date_from')?.trim() ?? ''
  const dateTo     = sp.get('date_to')?.trim() ?? ''
  const amountMin  = sp.get('amount_min')?.trim() ?? ''
  const amountMax  = sp.get('amount_max')?.trim() ?? ''

  let query = supabaseAdmin
    .from('orders')
    .select(`
      id, created_at, order_type, customer_name, customer_email, customer_phone, customer_notes,
      delivery_address, delivery_postcode, total_amount, status, delivery_status,
      promo_code_used, discount_applied, applied_deals, driver_id, stripe_session_id, refunded_amount, refund_status,
      drivers!orders_driver_id_fkey ( name ),
      order_items ( id, item_name, quantity, unit_price, extras, removals, spicy_level, additions, notes, deal_id, deal_instance, deal_unit_price )
    `)
    .order('created_at', { ascending: false })

  if (safeQ) {
    query = query.or(
      `customer_name.ilike.%${safeQ}%,customer_phone.ilike.%${safeQ}%,` +
      `customer_email.ilike.%${safeQ}%,delivery_postcode.ilike.%${safeQ}%,` +
      `short_ref.ilike.%${safeQ}%` + (FULL_ID.test(safeQ) ? `,id.eq.${safeQ}` : '')
    )
  }
  if (driverId) query = query.eq('driver_id', driverId)
  if (statuses) query = query.in('status', statuses.split(','))
  if (dateFrom) query = query.gte('created_at', `${dateFrom}T00:00:00`)
  if (dateTo)   query = query.lte('created_at', `${dateTo}T23:59:59`)
  const minVal = Number(amountMin)
  const maxVal = Number(amountMax)
  if (amountMin && !isNaN(minVal)) query = query.gte('total_amount', minVal)
  if (amountMax && !isNaN(maxVal)) query = query.lte('total_amount', maxVal)

  return query
}

function normalise(raw: Record<string, unknown>[]): AdminReceiptOrder[] {
  return raw.map((o) => ({
    id:                o.id as string,
    created_at:        o.created_at as string,
    order_type:        (o.order_type as string | null) ?? 'delivery',
    customer_name:     (o.customer_name as string | null) ?? null,
    customer_email:    (o.customer_email as string | null) ?? null,
    customer_phone:    (o.customer_phone as string | null) ?? null,
    customer_notes:    (o.customer_notes as string | null) ?? null,
    delivery_address:  (o.delivery_address as string | null) ?? null,
    delivery_postcode: (o.delivery_postcode as string | null) ?? null,
    total_amount:      Number(o.total_amount),
    status:            o.status as string,
    delivery_status:   (o.delivery_status as string | null) ?? null,
    promo_code_used:   (o.promo_code_used as string | null) ?? null,
    discount_applied:  Number(o.discount_applied ?? 0),
    applied_deals:     ((o.applied_deals as { deal_id: string; name: string; type: string; savings: number }[] | null) ?? null),
    driver_id:         (o.driver_id as string | null) ?? null,
    driver_name:       (o.drivers as { name: string } | null)?.name ?? null,
    stripe_session_id: (o.stripe_session_id as string | null) ?? null,
    refunded_amount:   Number(o.refunded_amount ?? 0),
    refund_status:     (o.refund_status as string | null) ?? null,
    order_items:       ((o.order_items as unknown[]) ?? []) as AdminReceiptOrder['order_items'],
  }))
}

/** Completed refunds matching the search (order ref / customer) and date range. */
function buildRefundQuery(sp: URLSearchParams, fields: string) {
  const safeQ    = searchText(sp)
  const dateFrom = sp.get('date_from')?.trim() ?? ''
  const dateTo   = sp.get('date_to')?.trim() ?? ''
  let query = supabaseAdmin.from('refunds').select(fields).eq('status', 'succeeded')
  if (safeQ) {
    query = query.or(
      `short_ref.ilike.%${safeQ.toUpperCase()}%,customer_name.ilike.%${safeQ}%,` +
      `customer_phone.ilike.%${safeQ}%,customer_email.ilike.%${safeQ}%`,
      { referencedTable: 'orders' },
    )
  }
  if (dateFrom) query = query.gte('created_at', `${dateFrom}T00:00:00`)
  if (dateTo)   query = query.lte('created_at', `${dateTo}T23:59:59`)
  return query
}

type RawRefund = {
  id: string; order_id: string; created_at: string; amount_pence: number
  refund_type: AdminReceiptRefund['refund_type']; reason: string; stripe_refund_id: string | null
  orders: { id: string; short_ref: string | null; customer_name: string | null; customer_phone: string | null } | null
}

function normaliseRefunds(raw: RawRefund[]): AdminReceiptRefund[] {
  return raw.map((r) => ({
    id: r.id,
    order_id: r.order_id,
    created_at: r.created_at,
    amount_pence: r.amount_pence,
    refund_type: r.refund_type,
    reason: r.reason,
    stripe_refund_id: r.stripe_refund_id,
    order_ref: `#${(r.orders?.short_ref ?? r.order_id.slice(-6)).toUpperCase()}`,
    customer_name: r.orders?.customer_name ?? null,
    customer_phone: r.orders?.customer_phone ?? null,
  }))
}

export async function GET(req: NextRequest) {
  const userPerms = await getUserPermissions()
  if (!userPerms || !hasPermission(userPerms, 'Receipts')) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const sp     = req.nextUrl.searchParams
  const format = sp.get('format') ?? 'json'
  const page   = Math.max(1, parseInt(sp.get('page') ?? '1', 10))
  const perPage = 50

  if (sp.get('kind') === 'refunds') {
    const join = 'orders!inner ( id, short_ref, customer_name, customer_phone, customer_email )'
    const [{ data, error }, { data: all }] = await Promise.all([
      buildRefundQuery(sp, `id, order_id, created_at, amount_pence, refund_type, reason, stripe_refund_id, ${join}`)
        .order('created_at', { ascending: false })
        .range((page - 1) * perPage, page * perPage - 1),
      buildRefundQuery(sp, `amount_pence, ${join}`),
    ])
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    const rows  = (all ?? []) as unknown as { amount_pence: number }[]
    const total = rows.length
    return NextResponse.json({
      refunds: normaliseRefunds((data ?? []) as unknown as RawRefund[]),
      total,
      page,
      pages: Math.max(1, Math.ceil(total / perPage)),
      summary: { refunded: rows.reduce((s, r) => s + r.amount_pence, 0) / 100 },
    })
  }

  // For CSV: fetch all matching rows (no pagination)
  if (format === 'csv') {
    const { data, error } = await buildQuery(sp).limit(5000)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    const csv      = toCsv(normalise((data ?? []) as Record<string, unknown>[]))
    const today    = new Date().toISOString().slice(0, 10)
    return new NextResponse(csv, {
      headers: {
        'Content-Type': 'text/csv',
        'Content-Disposition': `attachment; filename="receipts-${today}.csv"`,
      },
    })
  }

  // JSON: paginated + summary
  const [{ data, error }, { data: summaryData }] = await Promise.all([
    buildQuery(sp).range((page - 1) * perPage, page * perPage - 1),
    buildQuery(sp).select('total_amount'),
  ])

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const total   = summaryData?.length ?? 0
  const revenue = (summaryData ?? []).reduce((s: number, o: { total_amount: number }) => s + Number(o.total_amount), 0)
  const orders  = normalise((data ?? []) as Record<string, unknown>[])

  return NextResponse.json({
    orders,
    total,
    page,
    pages: Math.ceil(total / perPage),
    summary: { revenue },
  })
}
