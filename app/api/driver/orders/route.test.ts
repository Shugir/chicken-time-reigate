import { describe, it, expect, vi, beforeEach } from 'vitest'

// The route is thin: auth, two queries, then the pure view helpers (tested in
// lib/driver/view.test.ts). What is worth testing here is the access decision and the
// ownership boundaries — a driver must only ever receive their own orders.

const mockGetUser = vi.fn()
const mockStaffMaybeSingle = vi.fn()
const mockDriverMaybeSingle = vi.fn()
/** Rows the fake `orders` query returns, keyed by the delivery_status it filtered on. */
const mockActiveRows = vi.fn()
const mockCompletedRows = vi.fn()
/** Records the `.eq()` pairs each orders query applied, to prove the isolation clauses. */
const orderEqCalls: { table: string; column: string; value: unknown }[] = []

vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({ getAll: () => [] })),
}))

vi.mock('@supabase/ssr', () => ({
  createServerClient: vi.fn(() => ({ auth: { getUser: mockGetUser } })),
}))

vi.mock('@/lib/supabase-admin', () => {
  // A chainable stand-in that behaves like the supabase-js builder for the calls the
  // route makes and then resolves to the rows for that table.
  function ordersBuilder() {
    const filters: Record<string, unknown> = {}
    const builder: Record<string, unknown> = {}
    const chain = () => builder
    builder.select = chain
    builder.order = chain
    builder.limit = chain
    builder.eq = (column: string, value: unknown) => {
      filters[column] = value
      orderEqCalls.push({ table: 'orders', column, value })
      return builder
    }
    builder.then = (resolve: (v: unknown) => unknown) => {
      const rows = filters.delivery_status === 'out_for_delivery' ? mockActiveRows() : mockCompletedRows()
      return Promise.resolve(resolve({ data: rows, error: null }))
    }
    return builder
  }

  return {
    supabaseAdmin: {
      from: vi.fn((table: string) => {
        if (table === 'orders') return ordersBuilder()
        const single = table === 'drivers' ? mockDriverMaybeSingle : mockStaffMaybeSingle
        return { select: () => ({ eq: () => ({ maybeSingle: single }) }) }
      }),
    },
  }
})

import { GET } from './route'

const ACTIVE_ORDER = {
  id: 'aaaaaaaa-0000-0000-0000-000000000001',
  customer_name: 'Jane Smith',
  customer_phone: '01737 000000',
  delivery_address: '12 Bell Street',
  delivery_postcode: 'RH2 9AE',
  customer_notes: null,
  driver_notes: null,
  total_amount: 25.99,
  created_at: '2026-12-01T12:00:00.000Z',
  stop_sequence: 1,
  applied_deals: [{ name: 'VARIETY BUCKETS 8PCS', type: 'bundle', deal_id: 'deal-1', savings: 0 }],
  order_items: [
    { id: 'i1', item_name: 'Wings', quantity: 4, unit_price: 1, extras: [], removals: [], spicy_level: null, additions: [], notes: null, deal_id: 'deal-1', deal_instance: 1, deal_unit_price: 20 },
    { id: 'i2', item_name: 'Sprite', quantity: 1, unit_price: 1.5, extras: [], removals: [], spicy_level: null, additions: [], notes: null, deal_id: null, deal_instance: null, deal_unit_price: null },
  ],
}

const json = async (res: Response) => res.json() as Promise<Record<string, unknown>>

beforeEach(() => {
  vi.clearAllMocks()
  orderEqCalls.length = 0
  mockGetUser.mockResolvedValue({ data: { user: { id: 'user-1', email: 'a@a.com' } } })
  mockStaffMaybeSingle.mockResolvedValue({ data: { role: 'staff', permissions: ['Driver'] } })
  mockDriverMaybeSingle.mockResolvedValue({ data: { id: 'driver-1', name: 'Al', is_active: true, per_delivery_wage: 4.5 } })
  mockActiveRows.mockReturnValue([ACTIVE_ORDER])
  mockCompletedRows.mockReturnValue([])
})

describe('GET /api/driver/orders — access', () => {
  it('rejects a signed-out request', async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } })
    const res = await GET()
    expect(res.status).toBe(401)
  })

  it('rejects staff without the Driver permission', async () => {
    mockStaffMaybeSingle.mockResolvedValue({ data: { role: 'staff', permissions: ['Kitchen'] } })
    const res = await GET()
    expect(res.status).toBe(403)
  })

  it('distinguishes an unlinked account from a paused one, both refused', async () => {
    mockDriverMaybeSingle.mockResolvedValue({ data: null })
    const unlinked = await GET()
    expect(unlinked.status).toBe(403)
    expect(await json(unlinked)).toMatchObject({ reason: 'unlinked' })

    mockDriverMaybeSingle.mockResolvedValue({ data: { id: 'driver-1', name: 'Al', is_active: false, per_delivery_wage: 4.5 } })
    const inactive = await GET()
    expect(inactive.status).toBe(403)
    const body = await json(inactive)
    expect(body).toMatchObject({ reason: 'inactive' })
    // Neither state may hand back an order.
    expect(body).not.toHaveProperty('orders')
  })
})

describe('GET /api/driver/orders — payload', () => {
  it('returns the active orders with their items for the packing view', async () => {
    const body = await json(await GET())
    const orders = body.orders as typeof ACTIVE_ORDER[]
    expect(orders).toHaveLength(1)
    expect(orders[0].order_items).toHaveLength(2)
    expect(orders[0].order_items[0]).toMatchObject({ deal_id: 'deal-1', deal_instance: 1, deal_unit_price: 20 })
    // The deal title the bag manifest prints comes from applied_deals, flattened once.
    expect(body.dealNames).toEqual({ 'deal-1': 'VARIETY BUCKETS 8PCS' })
    // applied_deals itself is not forwarded: it is the server's bookkeeping.
    expect(orders[0]).not.toHaveProperty('applied_deals')
  })

  it('counts only this driver\'s own orders, in both queries', async () => {
    await GET()
    const againstDriverId = orderEqCalls.filter((c) => c.column === 'driver_id')
    expect(againstDriverId).toHaveLength(2)
    expect(againstDriverId.every((c) => c.value === 'driver-1')).toBe(true)
    expect(orderEqCalls.some((c) => c.column === 'delivery_status' && c.value === 'out_for_delivery')).toBe(true)
  })

  it('returns today\'s completed drops with the shift summary', async () => {
    const now = new Date()
    mockCompletedRows.mockReturnValue([
      { id: 'c1', customer_name: 'Sam', delivery_address: '1 A St', delivery_postcode: 'RH1 1AA', delivery_status: 'delivered', updated_at: now.toISOString(), order_items: [{ quantity: 2 }] },
      { id: 'old', customer_name: 'Old', delivery_address: null, delivery_postcode: null, delivery_status: 'delivered', updated_at: '2020-01-01T10:00:00.000Z', order_items: [{ quantity: 1 }] },
    ])

    const body = await json(await GET())
    const completed = body.completedToday as { id: string; itemCount: number }[]
    expect(completed.map((c) => c.id)).toEqual(['c1'])
    expect(completed[0].itemCount).toBe(2)
    expect(body.shiftSummary).toEqual({ completedCount: 1, perDeliveryWage: 4.5, estimatedEarnings: 4.5 })
  })

  it('never invents earnings when the shop has no per-delivery wage', async () => {
    mockDriverMaybeSingle.mockResolvedValue({ data: { id: 'driver-1', name: 'Al', is_active: true, per_delivery_wage: 0 } })
    mockCompletedRows.mockReturnValue([
      { id: 'c1', customer_name: null, delivery_address: null, delivery_postcode: null, delivery_status: 'delivered', updated_at: new Date().toISOString(), order_items: [{ quantity: 1 }] },
    ])
    const body = await json(await GET())
    expect(body.shiftSummary).toEqual({ completedCount: 1, perDeliveryWage: null, estimatedEarnings: 0 })
  })

  it('survives an order with no items and no applied deals', async () => {
    mockActiveRows.mockReturnValue([{ ...ACTIVE_ORDER, applied_deals: null, order_items: [] }])
    const body = await json(await GET())
    expect(body.dealNames).toEqual({})
    expect((body.orders as typeof ACTIVE_ORDER[])[0].order_items).toEqual([])
  })
})
