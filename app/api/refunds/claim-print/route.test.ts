import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

type Row = Record<string, unknown>
let db: Record<'refunds' | 'orders' | 'store_settings', Row[]>
let ordersDown = false
const touched: string[] = []

function query(table: keyof typeof db) {
  touched.push(table)
  let rows = db[table]
  let patch: Row | null = null
  const run = () => {
    if (patch) rows.forEach((r) => Object.assign(r, patch))
    return { data: table === 'orders' && ordersDown ? null : rows.map((r) => ({ ...r })), error: table === 'orders' && ordersDown ? { message: 'down' } : null }
  }
  const q = {
    select: () => q,
    update: (p: Row) => { patch = p; return q },
    eq: (col: string, v: unknown) => { rows = rows.filter((r) => r[col] === v); return q },
    is: (col: string, v: unknown) => { rows = rows.filter((r) => r[col] === v); return q },
    gte: (col: string, v: string) => { rows = rows.filter((r) => String(r[col]) >= v); return q },
    order: () => q,
    limit: () => q,
    maybeSingle: async () => { const { data, error } = run(); return { data: data?.[0] ?? null, error } },
    then: (resolve: (v: unknown) => unknown) => Promise.resolve(run()).then(resolve),
  }
  return q
}
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: keyof typeof db) => query(t) } }))
let perms: { email: string; role: string; permissions: string[]; isOwner: boolean } | null
vi.mock('@/lib/get-user-permissions', async (orig) => ({
  ...(await orig<typeof import('@/lib/get-user-permissions')>()),
  getUserPermissions: async () => perms,
}))

import { POST } from './route'

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const staff = (...permissions: string[]) => ({ email: 's@x', role: 'staff', permissions, isOwner: false })
const claim = async (body: Row = {}) => {
  const res = await POST(new NextRequest('http://x/api/refunds/claim-print', { method: 'POST', body: JSON.stringify(body) }))
  return { status: res.status, body: await res.json() }
}
const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString()
const refund = (id: string, over: Row = {}): Row => ({
  id, order_id: 'o1', amount_pence: 400, refund_type: 'items', status: 'succeeded', refunded_items_json: [{ order_item_id: 'i1', quantity: 2 }],
  reason: 'Missing item', note: null, issued_by_email: 'm@x', stripe_refund_id: 're_1', created_at: hoursAgo(0.1), printed_at: null, ...over,
})

beforeEach(() => {
  touched.length = 0
  ordersDown = false
  perms = staff('Kitchen')
  db = {
    refunds: [refund(A)],
    orders: [{ id: 'o1', short_ref: 'ABC123', customer_name: 'Sam', customer_email: null, customer_phone: null, total_amount: '20.00', order_items: [{ id: 'i1', item_name: 'Wings' }] }],
    store_settings: [],
  }
})

describe('POST /api/refunds/claim-print', () => {
  it('hands the slip to the first device that asks, and to nobody after it', async () => {
    const first = await claim()
    expect(first.body.receipts).toHaveLength(1)
    expect(first.body.receipts[0]).toMatchObject({ orderRef: '#ABC123', refundedNowPence: 400, reason: 'Missing item', items: [{ name: 'Wings', quantity: 2 }] })
    expect((await claim()).body.receipts).toEqual([])
  })

  it('the Refunds page and the kitchen board share one claim, whichever asks first', async () => {
    perms = staff('Refunds')
    expect((await claim({ id: A })).body.receipts).toHaveLength(1)
    perms = staff('Kitchen')
    expect((await claim()).body.receipts).toEqual([])

    db.refunds = [refund(B)]
    expect((await claim()).body.receipts).toHaveLength(1)
    perms = staff('Refunds')
    expect((await claim({ id: B })).body.receipts).toEqual([])
  })

  it('an id claims only that refund', async () => {
    db.refunds.push(refund(B))
    await claim({ id: B })
    expect(db.refunds.map((r) => r.printed_at !== null)).toEqual([false, true])
  })

  it('leaves failed, pending and old refunds alone', async () => {
    db.refunds = [refund('f', { status: 'failed' }), refund('p', { status: 'pending' }), refund('o', { created_at: hoursAgo(13) })]
    expect((await claim()).body.receipts).toEqual([])
    expect(db.refunds.every((r) => r.printed_at === null)).toBe(true)
  })

  it('gives the claim back when the slip cannot be built, so it prints next time', async () => {
    ordersDown = true
    expect((await claim()).status).toBe(500)
    expect(db.refunds[0].printed_at).toBeNull()
    ordersDown = false
    expect((await claim()).body.receipts).toHaveLength(1)
  })

  it('refuses callers without the right permission before any query', async () => {
    perms = null
    expect((await claim()).status).toBe(401)
    perms = staff('Driver')
    expect((await claim({ id: A })).status).toBe(403)
    perms = staff('Refunds') // may claim the one it just made, not every waiting slip
    expect((await claim()).status).toBe(403)
    expect((await claim({ id: 'nope' })).status).toBe(400)
    expect(touched).toEqual([])
  })
})
