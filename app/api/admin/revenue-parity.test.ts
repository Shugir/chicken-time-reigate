import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'
import type { NextRequest } from 'next/server'

// One dataset fed to the Dashboard route, the Analytics route and the Reports engine.
// Gross Sales, Refunds Processed and Net Sales (inc. VAT) must match to the penny.

type Row = Record<string, unknown>
const db: Record<string, Row[]> = { orders: [], refunds: [], promotions: [], drivers: [], staff_permissions: [{ email: 'o@x', role: 'owner', permissions: [] }] }

function query(table: string) {
  let rows = [...(db[table] ?? [])]
  let head = false
  const q = {
    select: (_f?: string, opts?: { head?: boolean }) => { head = !!opts?.head; return q },
    eq: (c: string, v: unknown) => { rows = rows.filter((r) => r[c] === v); return q },
    neq: (c: string, v: unknown) => { rows = rows.filter((r) => r[c] !== v); return q },
    is: (c: string, v: unknown) => { rows = rows.filter((r) => (r[c] ?? null) === v); return q },
    gte: (c: string, v: string) => { rows = rows.filter((r) => Date.parse(String(r[c])) >= Date.parse(v)); return q },
    lt: (c: string, v: string) => { rows = rows.filter((r) => Date.parse(String(r[c])) < Date.parse(v)); return q },
    order: () => q,
    limit: (n: number) => { rows = rows.slice(0, n); return q },
    maybeSingle: () => Promise.resolve({ data: rows[0] ?? null, error: null }),
    then: (resolve: (v: unknown) => unknown) =>
      Promise.resolve(head ? { data: null, count: rows.length, error: null } : { data: rows, count: rows.length, error: null }).then(resolve),
  }
  return q
}

vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => query(t) } }))
vi.mock('@/lib/get-user-permissions', async (orig) => ({
  ...(await orig<typeof import('@/lib/get-user-permissions')>()),
  getUserPermissions: async () => ({ email: 'o@x', role: 'owner', permissions: [], isOwner: true }),
}))
vi.mock('next/headers', () => ({ cookies: async () => ({ getAll: () => [] }) }))
vi.mock('@supabase/ssr', () => ({ createServerClient: () => ({ auth: { getUser: async () => ({ data: { user: { email: 'o@x' } } }) } }) }))

import { GET as dashboardGET } from './dashboard/route'
import { GET as analyticsGET } from './analytics/route'
import { pnlReport, profitAndLoss, type ReportInput, type ReportOrder, type ReportRefund } from '@/lib/reports/engine'

const TODAY = '2026-12-10'
const order = (o: Partial<ReportOrder> & { id: string; created_at: string }): ReportOrder => ({
  short_ref: o.id, updated_at: null, accepted_at: null, status: 'delivered', order_type: 'collection', total_amount: 10, delivery_fee: 0,
  stripe_payment_intent_id: `pi_${o.id}`, stripe_fee_pence: 20, refunded_amount: 0, driver_id: null, refused_by_driver_id: null,
  delivery_status: null, applied_deals: null, order_items: [{ quantity: 1, unit_price: Number(o.total_amount ?? 10), item_name: 'Wings', menu_item_id: null, deal_id: null, deal_instance: null, deal_unit_price: null }],
  ...o,
})
const refund = (id: string, pence: number, at: string, orderAt: string): ReportRefund & { status: string } => ({
  id, created_at: at, amount_pence: pence, refund_type: 'custom', reason: 'test', issued_by_email: null, stripe_refund_id: `re_${id}`,
  status: 'succeeded', orders: { short_ref: id, customer_name: 'Sam', created_at: orderAt },
})

const orders: ReportOrder[] = [
  order({ id: 'paid', created_at: `${TODAY}T11:00:00Z`, total_amount: 10 }),
  order({ id: 'charged_cancelled', created_at: `${TODAY}T11:10:00Z`, status: 'cancelled', accepted_at: `${TODAY}T11:11:00Z`, total_amount: 20, refunded_amount: 5 }),
  order({ id: 'released_hold', created_at: `${TODAY}T11:20:00Z`, status: 'cancelled', total_amount: 30 }),
  order({ id: 'awaiting', created_at: `${TODAY}T11:30:00Z`, status: 'pending_approval', total_amount: 15 }),
  order({ id: 'yesterday', created_at: '2026-12-09T20:42:00Z', total_amount: 34.99, refunded_amount: 34.99 }),
]
const refunds = [
  refund('r_cancel', 500, `${TODAY}T11:15:00Z`, `${TODAY}T11:10:00Z`),
  refund('r_prior', 3499, `${TODAY}T09:00:00Z`, '2026-12-09T20:42:00Z'), // prior-day order refunded today
]

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(`${TODAY}T18:00:00Z`))
  db.orders = orders as unknown as Row[]
  db.refunds = refunds as unknown as Row[]
})
afterAll(() => { vi.useRealTimers() })

const reportInput = (vatRate: number | null): ReportInput => ({
  range: { from: TODAY, to: TODAY }, bucket: 'day', vatRate,
  orders: orders.filter((o) => o.created_at.startsWith(TODAY) && o.status !== 'pending'),
  refunds: refunds.filter((r) => r.created_at.startsWith(TODAY)),
  expenses: [], driverNames: {}, dealNames: {}, itemCategories: {},
})

describe('Dashboard, Analytics and Reports agree on one day', () => {
  // Gross £30.00 (paid £10 + charged-then-cancelled £20); refunds processed £39.99 (£5 + £34.99 for a 9 Dec order).
  const expected = { gross: 3000, refunds: 3999, net: -999 }

  it('Dashboard', async () => {
    const d = await (await dashboardGET()).json()
    expect(Math.round(d.gross_today * 100)).toBe(expected.gross)
    expect(Math.round(d.refunded_today * 100)).toBe(expected.refunds)
    expect(Math.round(d.revenue_today * 100)).toBe(expected.net)
    expect(d.refunded_today_earlier).toBe(34.99)
  })

  it('Analytics (today)', async () => {
    const res = await analyticsGET(new Request('http://x/api/admin/analytics?days=today') as unknown as NextRequest)
    const { summary } = await res.json()
    expect(Math.round(summary.gross_revenue * 100)).toBe(expected.gross)
    expect(Math.round(summary.total_refunded * 100)).toBe(expected.refunds)
    expect(Math.round(summary.total_revenue * 100)).toBe(expected.net)
    expect(summary.total_orders).toBe(2)
  })

  it.each([null, 20])('Reports P&L with VAT %s', (vatRate) => {
    const p = profitAndLoss(reportInput(vatRate))
    expect(p.sales.takings).toBe(expected.gross)
    expect(p.sales.refunds).toBe(expected.refunds)
    expect(p.netRevenue).toBe(expected.net)
    const doc = pnlReport(reportInput(vatRate))
    const lines = doc.sections[0].rows.map((r) => r.line)
    expect(lines).toEqual(expect.arrayContaining(['Gross sales (inc. VAT)', 'Less: Refunds', 'Net sales (inc. VAT)']))
    expect(lines).not.toContain('Net revenue')
    if (vatRate) expect(lines).toEqual(expect.arrayContaining(['Less: Output VAT (20%, net of refunds)', 'Net revenue (ex-VAT)']))
    expect(doc.notes).toContain('Includes £34.99 refunded on 10 Dec 2026 for orders from earlier dates.')
  })
})
