import { describe, it, expect, vi, beforeEach } from 'vitest'

type Row = Record<string, unknown>
const db: Record<string, Row[]> = { orders: [], promotions: [], drivers: [], refunds: [] }

/** A tiny in-memory stand-in for the Supabase query builder: it applies the filters for real. */
function query(table: string) {
  let rows = [...(db[table] ?? [])]
  let head = false
  const q = {
    select: (_f?: string, opts?: { count?: string; head?: boolean }) => { head = !!opts?.head; return q },
    eq: (c: string, v: unknown) => { rows = rows.filter((r) => r[c] === v); return q },
    neq: (c: string, v: unknown) => { rows = rows.filter((r) => r[c] !== v); return q },
    is: (c: string, v: unknown) => { rows = rows.filter((r) => (r[c] ?? null) === v); return q },
    not: (c: string, _op: string, v: unknown) => { rows = rows.filter((r) => (r[c] ?? null) !== v); return q },
    gte: (c: string, v: string) => { rows = rows.filter((r) => String(r[c]) >= v); return q },
    lt: (c: string, v: string) => { rows = rows.filter((r) => String(r[c]) < v); return q },
    order: () => q,
    limit: (n: number) => { rows = rows.slice(0, n); return q },
    then: (resolve: (v: unknown) => unknown) =>
      Promise.resolve(head ? { data: null, count: rows.length, error: null } : { data: rows, count: rows.length, error: null }).then(resolve),
  }
  return q
}

vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => query(t) } }))
vi.mock('@/lib/get-user-permissions', async (orig) => ({
  ...(await orig<typeof import('@/lib/get-user-permissions')>()),
  getUserPermissions: async () => perms,
}))

const owner = { email: 'o@x', role: 'owner', permissions: [] as string[], isOwner: true }
let perms = owner

import { GET } from './route'

const now = () => new Date().toISOString()
const order = (over: Row): Row => ({
  id: crypto.randomUUID(), status: 'preparing', order_type: 'delivery', total_amount: 10,
  driver_id: null, created_at: now(), customer_name: 'A', order_items: [], ...over,
})

async function dashboard() {
  return (await GET()).json() as Promise<Record<string, unknown> & { recent_orders: { status: string }[] }>
}

beforeEach(() => { db.orders = []; db.refunds = []; perms = owner })

describe('GET /api/admin/dashboard', () => {
  it('does not raise the unassigned-driver alert for an unpaid, abandoned delivery checkout', async () => {
    db.orders = [order({ status: 'pending', total_amount: 34.99 })]
    const d = await dashboard()
    expect(d.unassigned_deliveries).toBe(0)
    expect(d.orders_today).toBe(0)
    expect(d.revenue_today).toBe(0)
    expect(d.recent_orders).toEqual([])
  })

  it('counts exactly what the Dispatch inbox shows: ready deliveries with no driver', async () => {
    db.orders = [
      order({ status: 'ready' }),                                  // in the inbox
      order({ status: 'ready', created_at: '2020-01-01T12:00:00Z' }), // old, still in the inbox
      order({ status: 'ready', driver_id: 'd1' }),                 // assigned
      order({ status: 'ready', order_type: 'pickup' }),            // collection
      order({ status: 'preparing' }),                              // kitchen still cooking
      order({ status: 'pending_approval' }),                       // not accepted yet
      order({ status: 'cancelled' }),
      order({ status: 'delivered' }),
    ]
    expect((await dashboard()).unassigned_deliveries).toBe(2)
  })

  it('counts an order cancelled after it was charged, less refunds processed today, like Reports', async () => {
    db.orders = [
      order({ status: 'cancelled', total_amount: 49.82, stripe_payment_intent_id: 'pi_a', refunded_amount: 49.82 }), // charged, fully refunded
      order({ status: 'cancelled', total_amount: 20, stripe_payment_intent_id: 'pi_b', accepted_at: now(), refunded_amount: 5 }), // £15 kept
      order({ status: 'cancelled', total_amount: 30, stripe_payment_intent_id: 'pi_c' }), // hold released
      order({ status: 'delivered', total_amount: 10 }),
    ]
    db.refunds = [
      { status: 'succeeded', amount_pence: 4982, created_at: now(), orders: { created_at: now() } },
      { status: 'succeeded', amount_pence: 500, created_at: now(), orders: { created_at: now() } },
    ]
    const d = await dashboard()
    expect(d.gross_today).toBe(79.82)
    expect(d.refunded_today).toBe(54.82)
    expect(d.revenue_today).toBe(25)
    expect(d.orders_today_confirmed).toBe(3)
  })

  it('counts failed refunds the customer is still owed, for staff who can act on them', async () => {
    const failed = { status: 'failed', stripe_refund_id: 're_1', amount_pence: 500, created_at: '2026-01-01T12:00:00Z', orders: { refunds: [] } }
    db.refunds = [failed, { ...failed, settled_at: now() }, { ...failed, stripe_refund_id: null }]
    expect((await dashboard()).failed_refunds).toBe(1)
    perms = { email: 'm@x', role: 'manager', permissions: ['Dashboard'], isOwner: false }
    expect((await dashboard()).failed_refunds).toBe(0)
  })

  it('keeps abandoned, awaiting and cancelled orders out of revenue', async () => {
    db.orders = [
      order({ status: 'pending', total_amount: 50 }),
      order({ status: 'pending_approval', total_amount: 20 }),
      order({ status: 'cancelled', total_amount: 30 }),
      order({ status: 'delivered', total_amount: 12.5 }),
    ]
    const d = await dashboard()
    expect(d.revenue_today).toBe(12.5)
    expect(d.orders_today_confirmed).toBe(1)
    expect(d.orders_today).toBe(3)
    expect(d.recent_orders.map((o) => o.status)).not.toContain('pending')
  })
})
