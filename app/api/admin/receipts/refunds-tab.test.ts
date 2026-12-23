import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const calls: { table: string; select: string; or: unknown[]; eq: unknown[] }[] = []
const REFUNDS = [{
  id: 'r1', order_id: 'aaaaaaaa-0000-0000-0000-000000e470a1', created_at: '2026-12-10T14:05:00Z',
  amount_pence: 500, refund_type: 'items', reason: 'Missing item', stripe_refund_id: 're_1',
  orders: { id: 'o', short_ref: 'E470A1', customer_name: 'Sam', customer_phone: '0770' },
}, {
  id: 'r2', order_id: 'bbbbbbbb-0000-0000-0000-0000000c0ffe', created_at: '2026-12-10T13:00:00Z',
  amount_pence: 1250, refund_type: 'full', reason: 'Late delivery', stripe_refund_id: 're_2',
  orders: { id: 'o2', short_ref: null, customer_name: null, customer_phone: null },
}]

function query(table: string) {
  const call = { table, select: '', or: [] as unknown[], eq: [] as unknown[] }
  calls.push(call)
  const q = {
    select: (s: string) => { call.select = s; return q },
    eq: (...a: unknown[]) => { call.eq.push(a); return q },
    or: (...a: unknown[]) => { call.or.push(a); return q },
    order: () => q, gte: () => q, lte: () => q, lt: () => q, neq: () => q, range: () => q, in: () => q, limit: () => q,
    then: (resolve: (v: unknown) => unknown) => Promise.resolve({ data: REFUNDS, error: null }).then(resolve),
  }
  return q
}
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => query(t) } }))
let perms: { email: string; role: string; permissions: string[]; isOwner: boolean } | null
vi.mock('@/lib/get-user-permissions', async (orig) => ({
  ...(await orig<typeof import('@/lib/get-user-permissions')>()),
  getUserPermissions: async () => perms,
}))

import { GET } from './route'
const get = (qs: string) => GET(new NextRequest(`http://x/api/admin/receipts?${qs}`))

beforeEach(() => { calls.length = 0; perms = { email: 'm@x', role: 'staff', permissions: ['Receipts'], isOwner: false } })

describe('GET /api/admin/receipts?kind=refunds', () => {
  it('lists only completed refunds, with order ref, customer and refunded total', async () => {
    const res = await get('kind=refunds&q=%23e470')
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.refunds[0]).toMatchObject({ id: 'r1', order_ref: '#E470A1', customer_name: 'Sam', amount_pence: 500, refund_type: 'items' })
    expect(body.refunds[1]).toMatchObject({ id: 'r2', order_ref: '#0C0FFE', customer_name: null, amount_pence: 1250 })
    expect(body.summary.refunded).toBe(17.5)
    expect(body.total).toBe(2)
    expect(calls.every((c) => c.table === 'refunds')).toBe(true)
    expect(calls[0].eq).toContainEqual(['status', 'succeeded'])
    // Search goes to the order (ref / customer), with the # stripped and the ref upper-cased.
    expect(calls[0].or[0]).toEqual([expect.stringContaining('short_ref.ilike.%E470%'), { referencedTable: 'orders' }])
    expect(calls[0].select).toContain('orders!inner')
  })

  it('the order receipts list is unchanged without kind', async () => {
    await get('')
    expect(calls.every((c) => c.table === 'orders')).toBe(true)
  })

  it('403 without the Receipts permission', async () => {
    perms = { email: 'd@x', role: 'staff', permissions: ['Driver'], isOwner: false }
    expect((await get('kind=refunds')).status).toBe(403)
    expect(calls).toEqual([])
  })
})
