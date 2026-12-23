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
let calls: unknown[][] = []

/**
 * orders has two foreign keys to drivers (driver_id, refused_by_driver_id), so PostgREST
 * refuses a bare `drivers(...)` embed with PGRST201. This fake does the same.
 */
function query() {
  let selected = ''
  const q = {
    select: (cols: string) => { selected = cols; return q },
    order: () => q, or: (...a: unknown[]) => { calls.push(['or', ...a]); return q }, eq: () => q, in: () => q, gte: () => q, lte: () => q,
    range: () => q, limit: () => q,
    then: (resolve: (v: unknown) => unknown) => {
      const ambiguous = /\bdrivers\s*\(/.test(selected)
      return Promise.resolve(ambiguous
        ? { data: null, error: { code: 'PGRST201', message: "Could not embed because more than one relationship was found for 'orders' and 'drivers'" } }
        : { data: ROWS, error: null }).then(resolve)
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

beforeEach(() => { perms = { email: 'm@x', role: 'staff', permissions: ['Receipts'], isOwner: false } })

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

  it('needs the Receipts permission', async () => {
    perms = { email: 'k@x', role: 'staff', permissions: ['Kitchen'], isOwner: false }
    expect((await GET(new NextRequest('http://x/api/admin/receipts'))).status).toBe(403)
  })
})
