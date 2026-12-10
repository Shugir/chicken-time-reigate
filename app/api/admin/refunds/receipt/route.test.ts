import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

type Row = Record<string, unknown>
let db: { refunds: Row[]; orders: Row[]; store_settings: Row[] }
const touched: string[] = []

function query(table: keyof typeof db) {
  touched.push(table)
  let rows = db[table]
  const q = {
    select: () => q,
    eq: (col: string, v: unknown) => { rows = rows.filter((r) => r[col] === v); return q },
    limit: () => q,
    maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
    then: (resolve: (v: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(resolve),
  }
  return q
}
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: keyof typeof db) => query(t) } }))
let perms: { email: string; role: string; permissions: string[]; isOwner: boolean } | null
vi.mock('@/lib/get-user-permissions', async (orig) => ({
  ...(await orig<typeof import('@/lib/get-user-permissions')>()),
  getUserPermissions: async () => perms,
}))

import { GET } from './route'
const get = (id = 'r1') => GET(new NextRequest(`http://x/api/admin/refunds/receipt?id=${id}`))

beforeEach(() => {
  touched.length = 0
  perms = { email: 'm@x', role: 'staff', permissions: ['Refunds'], isOwner: false }
  db = {
    refunds: [
      { id: 'r1', order_id: 'o1', amount_pence: 400, refund_type: 'custom', status: 'succeeded', refunded_items_json: [], reason: 'Goodwill / Other', note: null, issued_by_email: 'm@x', stripe_refund_id: 're_1', created_at: '2026-12-10T12:00:00Z' },
      { id: 'r2', order_id: 'o1', amount_pence: 100, refund_type: 'custom', status: 'pending', refunded_items_json: [], reason: 'Goodwill / Other', note: null, issued_by_email: 'm@x', stripe_refund_id: null, created_at: '2026-12-10T13:00:00Z' },
    ],
    orders: [{ id: 'o1', short_ref: 'ABC123', customer_name: 'Sam', customer_email: 's@x', customer_phone: null, total_amount: '20.00', order_items: [] }],
    store_settings: [{ store_address: '1 High St', contact_phone: '01737', show_vat: false, vat_rate: 20 }],
  }
})

describe('GET /api/admin/refunds/receipt', () => {
  it('builds the receipt for a completed refund', async () => {
    const res = await get()
    expect(res.status).toBe(200)
    const { receipt } = await res.json()
    expect(receipt).toMatchObject({ orderRef: '#ABC123', stripeRefundId: 're_1', refundedNowPence: 400, refundedToDatePence: 400, netPence: 1600, storeAddress: '1 High St', typeLabel: 'Custom Amount' })
  })
  it('Receipts staff can print it too', async () => {
    perms = { email: 'r@x', role: 'staff', permissions: ['Receipts'], isOwner: false }
    expect((await get()).status).toBe(200)
  })
  it('409 for a refund Stripe has not completed; 404 for an unknown one', async () => {
    expect((await get('r2')).status).toBe(409)
    expect((await get('nope')).status).toBe(404)
  })
  it('401 signed out, 403 without Refunds or Receipts, before any query', async () => {
    perms = null
    expect((await get()).status).toBe(401)
    perms = { email: 'd@x', role: 'staff', permissions: ['Driver', 'Kitchen'], isOwner: false }
    expect((await get()).status).toBe(403)
    expect(touched).toEqual([])
  })
})
