import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const ROWS = [
  {
    id: 'aaaaaaaa-0000-0000-0000-00000e470a1', created_at: '2026-12-10T12:00:00Z', order_type: 'delivery',
    customer_name: 'Sam', customer_email: 's@x', customer_phone: null, customer_notes: null,
    delivery_address: '1 High St', delivery_postcode: 'RH2 1AA', total_amount: '16.00', status: 'delivered',
    delivery_status: 'delivered', promo_code_used: null, discount_applied: 0, applied_deals: null,
    driver_id: 'd1', stripe_session_id: 'cs_1', refunded_amount: '2.50', refund_status: 'partial',
    drivers: { name: 'Shugir' }, order_items: [],
  },
]
let rows: Record<string, unknown>[] = ROWS
let calls: unknown[][] = []

/**
 * orders has two foreign keys to drivers (driver_id, refused_by_driver_id), so PostgREST
 * refuses a bare `drivers(...)` embed with PGRST201. This fake does the same.
 */
function query() {
  let selected = ''
  let window = [0, 1000]
  const q = {
    select: (cols: string) => { selected = cols; return q },
    order: () => q, or: (...a: unknown[]) => { calls.push(['or', ...a]); return q }, eq: () => q, lte: () => q, limit: () => q,
    in: (...a: unknown[]) => { calls.push(['in', ...a]); return q },
    neq: (...a: unknown[]) => { calls.push(['neq', ...a]); return q },
    gte: (...a: unknown[]) => { calls.push(['gte', ...a]); return q },
    lt: (...a: unknown[]) => { calls.push(['lt', ...a]); return q },
    // Like PostgREST: never more than 1000 rows in one answer.
    range: (from: number, to: number) => { window = [from, Math.min(to + 1, from + 1000)]; return q },
    then: (resolve: (v: unknown) => unknown) => {
      const ambiguous = /\bdrivers\s*\(/.test(selected)
      return Promise.resolve(ambiguous
        ? { data: null, error: { code: 'PGRST201', message: "Could not embed because more than one relationship was found for 'orders' and 'drivers'" } }
        : { data: rows.slice(window[0], window[1]), error: null }).then(resolve)
    },
  }
  return q
}

vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: () => query() } }))
let perms: { email: string; role: string; permissions: string[]; isOwner: boolean } | null
vi.mock('@/lib/get-user-permissions', async (orig) => ({
  ...(await orig<typeof import('@/lib/get-user-permissions')>()),
  getUserPermissions: async () => perms,
}))

import { GET } from './route'

beforeEach(() => { rows = ROWS; calls = []; perms = { email: 'm@x', role: 'staff', permissions: ['Receipts'], isOwner: false } })

describe('GET /api/admin/receipts', () => {
  it('lists orders with the driver name and refund badge fields', async () => {
    const res = await GET(new NextRequest('http://x/api/admin/receipts?page=1'))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.orders).toHaveLength(1)
    expect(body.orders[0]).toMatchObject({ driver_name: 'Shugir', refunded_amount: 2.5, refund_status: 'partial', total_amount: 16 })
    expect(body.total).toBe(1)
  })

  it('CSV export works too', async () => {
    const res = await GET(new NextRequest('http://x/api/admin/receipts?format=csv'))
    expect(res.status).toBe(200)
    expect(await res.text()).toContain('#E470A1')
  })

  const row = (over: Record<string, unknown>) => ({ ...ROWS[0], refunded_amount: 0, stripe_payment_intent_id: 'pi', accepted_at: null, ...over })

  it('totals only money taken, less refunds', async () => {
    rows = [
      row({ total_amount: '16.00', refunded_amount: '2.50' }),
      row({ total_amount: '30.00', status: 'cancelled' }),            // hold released
      row({ total_amount: '40.00', status: 'pending_approval' }),
      row({ total_amount: '20.00', status: 'cancelled', accepted_at: '2026-12-10T12:01:00Z' }), // charged, not refunded
    ]
    const body = await (await GET(new NextRequest('http://x/api/admin/receipts'))).json()
    expect(body.summary.revenue).toBe(33.5)
    expect(body.total).toBe(4)
  })

  it('leaves unpaid checkouts out, and orders no money was taken for out of the CSV', async () => {
    rows = [row({}), row({ customer_name: 'Released', status: 'cancelled' })]
    const csv = await (await GET(new NextRequest('http://x/api/admin/receipts?format=csv'))).text()
    expect(csv).toContain('Sam')
    expect(csv).not.toContain('Released')
    expect(calls).toContainEqual(['neq', 'status', 'pending'])
  })

  it('lists unpaid checkouts when asked for them, and counts no money', async () => {
    rows = [row({ status: 'pending' })]
    const body = await (await GET(new NextRequest('http://x/api/admin/receipts?status=pending'))).json()
    expect(calls).not.toContainEqual(['neq', 'status', 'pending'])
    expect(body).toMatchObject({ total: 1, summary: { revenue: 0 } })
  })

  it('counts and exports past 1000 orders', async () => {
    rows = Array.from({ length: 1500 }, () => row({ total_amount: '1.00' }))
    const body = await (await GET(new NextRequest('http://x/api/admin/receipts'))).json()
    expect(body).toMatchObject({ total: 1500, pages: 30, summary: { revenue: 1500 } })
    const csv = await (await GET(new NextRequest('http://x/api/admin/receipts?format=csv'))).text()
    expect(csv.split('\n')).toHaveLength(1501)
  })

  const searched = async (q: string) => {
    calls = []
    await GET(new NextRequest(`http://x/api/admin/receipts?q=${encodeURIComponent(q)}`))
    return calls.find(([name]) => name === 'or')?.[1] as string | undefined
  }

  // orders.id is a uuid, which Postgres will not match as text: that failed every search.
  it('searches the order reference as staff see it, with or without the #', async () => {
    for (const q of ['#c4b8c7', 'C4B8C7']) {
      const filter = await searched(q)
      expect(filter?.toUpperCase()).toContain('SHORT_REF.ILIKE.%C4B8C7%')
      expect(filter).not.toMatch(/(^|,)id\./)
    }
    expect(await searched('#')).toBeUndefined()
  })

  it('finds an order by its full id', async () => {
    const id = '1a98c70f-96ec-4c94-a2af-bff5b84abaa5'
    expect(await searched(id)).toContain(`,id.eq.${id}`)
  })

  it('filters by London days, not UTC ones', async () => {
    await GET(new NextRequest('http://x/api/admin/receipts?date_from=2026-07-14&date_to=2026-07-14'))
    expect(calls).toContainEqual(['gte', 'created_at', '2026-07-13T23:00:00.000Z'])
    expect(calls).toContainEqual(['lt', 'created_at', '2026-07-14T23:00:00.000Z'])
  })

  it('needs the Receipts permission', async () => {
    perms = { email: 'k@x', role: 'staff', permissions: ['Kitchen'], isOwner: false }
    expect((await GET(new NextRequest('http://x/api/admin/receipts'))).status).toBe(403)
  })
})
