import { describe, it, expect, vi, beforeEach } from 'vitest'
import { needsDriver } from '@/lib/admin/pipeline'

type Row = Record<string, unknown>
const db: Record<string, Row[]> = {}

/** In-memory stand-in for the Supabase builder: filters, updates and counts are applied for real. */
function query(table: string) {
  const filters: ((r: Row) => boolean)[] = []
  let patch: Row | null = null
  let head = false
  const match = () => (db[table] ?? []).filter((r) => filters.every((f) => f(r)))
  const run = () => {
    const rows = match()
    if (patch) rows.forEach((r) => Object.assign(r, patch))
    return { data: head ? null : rows.map((r) => ({ ...r })), count: rows.length, error: null }
  }
  const q = {
    select: (_f?: string, opts?: { head?: boolean }) => { head = !!opts?.head; return q },
    update: (p: Row) => { patch = p; return q },
    eq: (c: string, v: unknown) => { filters.push((r) => r[c] === v); return q },
    maybeSingle: async () => ({ data: match()[0] ?? null, error: null }),
    then: (resolve: (v: unknown) => unknown) => Promise.resolve(run()).then(resolve),
  }
  return q
}

let signedIn: { id: string; email: string } | null = null
vi.mock('next/headers', () => ({ cookies: async () => ({ getAll: () => [] }) }))
vi.mock('@supabase/ssr', () => ({
  createServerClient: () => ({ auth: { getUser: async () => ({ data: { user: signedIn } }) } }),
}))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => query(t) } }))

import { PATCH } from './route'

function call(orderId: string, body: unknown) {
  const req = new Request(`http://x/api/driver/orders/${orderId}`, { method: 'PATCH', body: JSON.stringify(body) })
  return PATCH(req as never, { params: Promise.resolve({ id: orderId }) })
}
const order = (id: string) => db.orders.find((o) => o.id === id)!

beforeEach(() => {
  signedIn = { id: 'u-sam', email: 'sam@x' }
  db.staff_permissions = [{ email: 'sam@x', role: 'staff', permissions: ['Driver'] }]
  db.drivers = [
    { id: 'd-sam', user_id: 'u-sam', is_active: true, status: 'on_delivery', name: 'Sam' },
    { id: 'd-alex', user_id: 'u-alex', is_active: true, status: 'on_delivery', name: 'Alex' },
  ]
  db.orders = [
    { id: 'o1', status: 'dispatched', order_type: 'delivery', driver_id: 'd-sam', delivery_status: 'out_for_delivery', stop_sequence: 1 },
    { id: 'o2', status: 'dispatched', order_type: 'delivery', driver_id: 'd-alex', delivery_status: 'out_for_delivery', stop_sequence: 1 },
  ]
})

describe('PATCH /api/driver/orders/[id] refuse', () => {
  it('unassigns the order, logs the refusal and puts it back in the Dispatch inbox', async () => {
    const res = await call('o1', { action: 'refuse', reason: 'Too far' })
    expect(res.status).toBe(200)

    const o = order('o1')
    expect(o).toMatchObject({ driver_id: null, status: 'ready', delivery_status: null, refused_by_driver_id: 'd-sam', refused_reason: 'Too far' })
    expect(typeof o.refused_at).toBe('string')
    expect(needsDriver(o as never)).toBe(true) // Dispatch inbox + /admin alert
    expect(db.drivers.find((d) => d.id === 'd-sam')!.status).toBe('available')
  })

  it('accepts a refusal without a reason', async () => {
    expect((await call('o1', { action: 'refuse' })).status).toBe(200)
    expect(order('o1').refused_reason).toBeNull()
  })

  it("cannot refuse another driver's order", async () => {
    const res = await call('o2', { action: 'refuse' })
    expect(res.status).toBe(404)
    expect(order('o2')).toMatchObject({ driver_id: 'd-alex', status: 'dispatched' })
  })

  it('keeps the driver on delivery while other stops remain', async () => {
    db.orders.push({ id: 'o3', status: 'dispatched', order_type: 'delivery', driver_id: 'd-sam', delivery_status: 'out_for_delivery', stop_sequence: 2 })
    await call('o1', { action: 'refuse' })
    expect(db.drivers.find((d) => d.id === 'd-sam')!.status).toBe('on_delivery')
  })

  it('refuses a second tap once the order has already left the driver', async () => {
    await call('o1', { action: 'refuse' })
    expect((await call('o1', { action: 'refuse' })).status).toBe(404)
  })

  it('rejects an unknown action and a signed-out caller', async () => {
    expect((await call('o1', { action: 'teleport' })).status).toBe(400)
    signedIn = null
    expect((await call('o1', { action: 'refuse' })).status).toBe(401)
  })
})
