// app/api/admin/receipts/route.ts
import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { getUserPermissions, hasPermission } from '@/lib/get-user-permissions'
import type { AdminReceiptRefund } from '@/components/admin/receipts/types'
import { isPaidSale, type PaidOrderFields } from '@/lib/admin/pipeline'
import { fetchAll } from '@/lib/reports/load'
import { toCsv } from './csv'
import { buildQuery, dayBounds, normalise, searchText } from './query'

export const dynamic = 'force-dynamic'

/** The money columns the totals need. */
const MONEY = 'status, total_amount, refunded_amount, stripe_payment_intent_id, accepted_at'
type Page<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>
type MoneyRow = PaidOrderFields & { total_amount: number | string }

/** Completed refunds matching the search (order ref / customer) and date range. */
function buildRefundQuery(sp: URLSearchParams, fields: string) {
  const safeQ    = searchText(sp)
  const { start, end } = dayBounds(sp)
  let query = supabaseAdmin.from('refunds').select(fields).eq('status', 'succeeded')
  if (safeQ) {
    query = query.or(
      `short_ref.ilike.%${safeQ.toUpperCase()}%,customer_name.ilike.%${safeQ}%,` +
      `customer_phone.ilike.%${safeQ}%,customer_email.ilike.%${safeQ}%`,
      { referencedTable: 'orders' },
    )
  }
  if (start) query = query.gte('created_at', start)
  if (end)   query = query.lt('created_at', end)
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
  try {
    return await receipts(req)
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Could not load receipts' }, { status: 500 })
  }
}

async function receipts(req: NextRequest) {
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
    const [{ data, error }, rows] = await Promise.all([
      buildRefundQuery(sp, `id, order_id, created_at, amount_pence, refund_type, reason, stripe_refund_id, ${join}`)
        .order('created_at', { ascending: false })
        .range((page - 1) * perPage, page * perPage - 1),
      fetchAll<{ amount_pence: number }>((from, to) =>
        buildRefundQuery(sp, `amount_pence, ${join}`).order('created_at').order('id').range(from, to) as unknown as Page<{ amount_pence: number }>),
    ])
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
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
    const rows = await fetchAll<Record<string, unknown>>((from, to) => buildQuery(sp).range(from, to))
    // Only orders money was taken for, so the Total column adds up to sales.
    const csv      = toCsv(normalise(rows.filter((o) => isPaidSale(o as unknown as PaidOrderFields))))
    const today    = new Date().toISOString().slice(0, 10)
    return new NextResponse(csv, {
      headers: {
        'Content-Type': 'text/csv',
        'Content-Disposition': `attachment; filename="receipts-${today}.csv"`,
      },
    })
  }

  // JSON: paginated + summary
  const [{ data, error }, all] = await Promise.all([
    buildQuery(sp).range((page - 1) * perPage, page * perPage - 1),
    fetchAll<MoneyRow>((from, to) => buildQuery(sp).range(from, to).select(MONEY) as unknown as Page<MoneyRow>),
  ])

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const total   = all.length
  const revenue = all.filter(isPaidSale)
    .reduce((s, o) => s + Math.round((Number(o.total_amount) - Number(o.refunded_amount ?? 0)) * 100), 0) / 100
  const orders  = normalise((data ?? []) as Record<string, unknown>[])

  return NextResponse.json({
    orders,
    total,
    page,
    pages: Math.ceil(total / perPage),
    summary: { revenue },
  })
}
