import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

type Row = Record<string, unknown>
let orders: Row[]
let refunds: Row[]
let perms: { email: string; userId?: string; role: string; permissions: string[]; isOwner: boolean } | null
const stripeRefund = vi.fn()

const items = [
  { id: 'wings', item_name: 'Wings', quantity: 2, unit_price: 5 },
  { id: 'fries', item_name: 'Fries', quantity: 1, unit_price: 3.5 },
]

/** orders come back with their live refunds nested, like the real select. */
function query(table: string) {
  let rows: Row[] = table === 'orders'
    ? orders.map((o) => ({ ...o, refunds: refunds.filter((r) => r.order_id === o.id) }))
    : table === 'refunds' ? refunds : []
  let patch: Row | null = null
  const q = {
    select: () => q, order: () => q, limit: () => q, in: () => q, or: () => q, gte: () => q,
    eq: (c: string, v: unknown) => { rows = rows.filter((r) => r[c] === v); return q },
    update: (p: Row) => { patch = p; return q },
    maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
    then: (resolve: (v: unknown) => unknown) => {
      if (patch) for (const r of rows) Object.assign(orders.find((o) => o.id === r.id)!, patch)
      return Promise.resolve({ data: rows, error: null }).then(resolve)
    },
  }
  return q
}

/** The two SQL functions, same rules: lock-free here, single-threaded test. */
function rpc(fn: string, a: Row) {
  if (fn === 'claim_refund') {
    const hit = refunds.find((r) => r.idempotency_key === a.p_key)
    if (hit) return Promise.resolve({ data: hit, error: null })
    const order = orders.find((o) => o.id === a.p_order_id)!
    const used = refunds.filter((r) => r.order_id === order.id && r.status !== 'failed').reduce((s, r) => s + (r.amount_pence as number), 0)
    if ((a.p_amount_pence as number) > Math.round(Number(order.total_amount) * 100) - used) {
      return Promise.resolve({ data: null, error: { message: 'RF409: refund exceeds the remaining balance' } })
    }
    const row = {
      id: `rf-${refunds.length + 1}`, order_id: order.id, idempotency_key: a.p_key, amount_pence: a.p_amount_pence,
      refund_type: a.p_type, refunded_items_json: a.p_items, reason: a.p_reason, note: a.p_note,
      issued_by_staff_id: a.p_staff_id, issued_by_email: a.p_staff_email, status: 'pending', stripe_refund_id: null,
    }
    refunds.push(row)
    return Promise.resolve({ data: row, error: null })
  }
  if (fn === 'finalize_refund') {
    const row = refunds.find((r) => r.id === a.p_refund_id)!
    Object.assign(row, { status: a.p_status, stripe_refund_id: a.p_stripe_refund_id ?? row.stripe_refund_id, error: a.p_error })
    const order = orders.find((o) => o.id === row.order_id)!
    const done = refunds.filter((r) => r.order_id === order.id && r.status === 'succeeded').reduce((s, r) => s + (r.amount_pence as number), 0)
    order.refunded_amount = done / 100
    order.refund_status = done === 0 ? null : done >= Math.round(Number(order.total_amount) * 100) ? 'full' : 'partial'
    return Promise.resolve({ data: row, error: null })
  }
  throw new Error(`unexpected rpc ${fn}`)
}

vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => query(t), rpc: (f: string, a: Row) => rpc(f, a) } }))
vi.mock('@/lib/get-user-permissions', async (orig) => ({
  ...(await orig<typeof import('@/lib/get-user-permissions')>()),
  getUserPermissions: async () => perms,
}))
vi.mock('@/lib/kitchen/stripe-adapter', () => ({
  createStripeRefund: (...args: unknown[]) => stripeRefund(...args),
  retrieveCheckoutSession: async () => ({ status: 'ok', session: { id: 'cs_1', payment_status: 'paid', metadata: null, payment_intent: 'pi_from_session' } }),
}))

import { GET, POST } from './route'

let keySeq = 0
const post = (body: Row) => POST(new NextRequest('http://x/api/admin/refunds', {
  method: 'POST', body: JSON.stringify({ order_id: 'o1', reason: 'Missing item', idempotency_key: `key-${++keySeq}-abcdef`, ...body }),
}))

beforeEach(() => {
  orders = [{
    id: 'o1', status: 'delivered', total_amount: 16, delivery_fee: 2.5, refunded_amount: 0, refund_status: null,
    stripe_payment_intent_id: 'pi_1', stripe_session_id: 'cs_1', order_items: items,
  }]
  refunds = []
  perms = { email: 'manager@x', userId: 'u-1', role: 'staff', permissions: ['Refunds'], isOwner: false }
  stripeRefund.mockReset().mockImplementation(async (_pi: string, amount: number) => ({ id: `re_${amount}`, status: 'succeeded' }))
})

describe('POST /api/admin/refunds', () => {
  it('full refund: refunds the whole balance on Stripe and records it', async () => {
    const res = await post({ type: 'full' })
    expect(res.status).toBe(200)
    expect(stripeRefund).toHaveBeenCalledWith('pi_1', 1600, expect.stringMatching(/^key-/))
    expect(refunds[0]).toMatchObject({ status: 'succeeded', stripe_refund_id: 're_1600', refund_type: 'full', issued_by_email: 'manager@x', issued_by_staff_id: 'u-1' })
    expect(orders[0]).toMatchObject({ refunded_amount: 16, refund_status: 'full' })
  })

  it('items: server computes the amount; client figures are ignored', async () => {
    const res = await post({ type: 'items', amount_pence: 99999, items: [{ order_item_id: 'wings', quantity: 1 }] })
    expect(res.status).toBe(200)
    expect(stripeRefund).toHaveBeenCalledWith('pi_1', 500, expect.any(String))
    expect(refunds[0].refunded_items_json).toEqual([{ order_item_id: 'wings', quantity: 1 }])
    expect(orders[0]).toMatchObject({ refunded_amount: 5, refund_status: 'partial' })
  })

  it('delivery fee only', async () => {
    expect((await post({ type: 'delivery', reason: 'Late delivery' })).status).toBe(200)
    expect(stripeRefund).toHaveBeenCalledWith('pi_1', 250, expect.any(String))
    expect((await post({ type: 'delivery', reason: 'Late delivery' })).status).toBe(400) // only once
  })

  it('custom partial, then over-refund blocked', async () => {
    expect((await post({ type: 'custom', amount_pence: 250, reason: 'Goodwill / Other', note: 'Sorry!' })).status).toBe(200)
    expect(refunds[0].note).toBe('Sorry!')
    const over = await post({ type: 'custom', amount_pence: 1351 })
    expect(over.status).toBe(400)
    expect(stripeRefund).toHaveBeenCalledTimes(1)
  })

  it('idempotency: the same key twice refunds once and replays the result', async () => {
    const body = { type: 'full', idempotency_key: 'same-key-123456' }
    const first = await POST(new NextRequest('http://x', { method: 'POST', body: JSON.stringify({ order_id: 'o1', reason: 'Wrong item', ...body }) }))
    const again = await POST(new NextRequest('http://x', { method: 'POST', body: JSON.stringify({ order_id: 'o1', reason: 'Wrong item', ...body }) }))
    expect(first.status).toBe(200)
    expect(again.status).toBe(200)
    expect(await again.json()).toMatchObject({ replayed: true })
    expect(stripeRefund).toHaveBeenCalledTimes(1)
    expect(refunds).toHaveLength(1)
  })

  it('a Stripe outage keeps the claim pending; retrying with the same key resumes, never doubles', async () => {
    stripeRefund.mockRejectedValueOnce(Object.assign(new Error('timeout'), { type: 'StripeConnectionError' }))
    const body = JSON.stringify({ order_id: 'o1', reason: 'Wrong item', type: 'full', idempotency_key: 'retry-key-123456' })
    expect((await POST(new NextRequest('http://x', { method: 'POST', body }))).status).toBe(503)
    expect(refunds[0].status).toBe('pending')
    // A different request meanwhile cannot spend the held money
    expect((await post({ type: 'custom', amount_pence: 100 })).status).toBe(400)
    expect((await POST(new NextRequest('http://x', { method: 'POST', body }))).status).toBe(200)
    expect(stripeRefund).toHaveBeenNthCalledWith(2, 'pi_1', 1600, 'retry-key-123456')
    expect(refunds.filter((r) => r.status === 'succeeded')).toHaveLength(1)
  })

  it('a definite Stripe decline frees the balance', async () => {
    stripeRefund.mockRejectedValueOnce(Object.assign(new Error('charge already refunded'), { type: 'StripeInvalidRequestError' }))
    expect((await post({ type: 'full' })).status).toBe(502)
    expect(refunds[0].status).toBe('failed')
    expect(orders[0].refund_status).toBeNull()
  })

  it('resolves the payment intent from the Checkout Session when only that was saved', async () => {
    orders[0].stripe_payment_intent_id = null
    expect((await post({ type: 'custom', amount_pence: 100 })).status).toBe(200)
    expect(stripeRefund).toHaveBeenCalledWith('pi_from_session', 100, expect.any(String))
    expect(orders[0].stripe_payment_intent_id).toBe('pi_from_session')
  })

  it('refuses uncaptured orders, bad reasons and missing keys', async () => {
    orders[0].status = 'pending_approval'
    expect((await post({ type: 'full' })).status).toBe(400)
    orders[0].status = 'delivered'
    expect((await post({ type: 'full', reason: 'Because' })).status).toBe(400)
    expect((await post({ type: 'full', idempotency_key: '' })).status).toBe(400)
    expect(stripeRefund).not.toHaveBeenCalled()
  })

  it('admin/manager only: no Refunds permission → 403, nothing refunded', async () => {
    perms = { email: 'k@x', role: 'staff', permissions: ['Kitchen'], isOwner: false }
    expect((await post({ type: 'full' })).status).toBe(403)
    expect((await GET(new NextRequest('http://x/api/admin/refunds?view=history'))).status).toBe(403)
    perms = null
    expect((await post({ type: 'full' })).status).toBe(403)
    expect(stripeRefund).not.toHaveBeenCalled()
  })
})
