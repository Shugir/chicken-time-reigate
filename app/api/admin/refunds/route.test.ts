import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

type Row = Record<string, unknown>
let orders: Row[]
let refunds: Row[]
let voucher: { state: string; uses_count: number }
let perms: { email: string; userId?: string; role: string; permissions: string[]; isOwner: boolean } | null
const stripeRefund = vi.fn()
const stripePayment = vi.fn()
/** Filters the list query was built with, for asserting on. */
let calls: { method: string; args: unknown[] }[]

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
  const rec = (method: string) => (...args: unknown[]) => { calls.push({ method, args }); return q }
  const q = {
    select: () => q, order: () => q, limit: () => q, is: (c: string, v: unknown) => { rows = rows.filter((r) => (r[c] ?? null) === v); return q }, in: rec('in'), or: rec('or'), gte: rec('gte'), not: rec('not'),
    range: (from: number, to: number) => { calls.push({ method: 'range', args: [from, to] }); rows = rows.slice(from, to + 1); return q },
    eq: (c: string, v: unknown) => { calls.push({ method: 'eq', args: [c, v] }); rows = rows.filter((r) => r[c] === v); return q },
    update: (p: Row) => { patch = p; return q },
    maybeSingle: async () => {
      if (patch && rows[0]) Object.assign(refunds.find((r) => r.id === rows[0].id)!, patch)
      return { data: rows[0] ?? null, error: null }
    },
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
    if (!(row.status === 'failed' && row.stripe_refund_id)) Object.assign(row, { status: a.p_status, stripe_refund_id: a.p_stripe_refund_id ?? row.stripe_refund_id, error: a.p_error })
    const order = orders.find((o) => o.id === row.order_id)!
    const done = refunds.filter((r) => r.order_id === order.id && r.status === 'succeeded').reduce((s, r) => s + (r.amount_pence as number), 0)
    order.refunded_amount = done / 100
    order.refund_status = done === 0 ? null : done >= Math.round(Number(order.total_amount) * 100) ? 'full' : 'partial'
    return Promise.resolve({ data: row, error: null })
  }
  if (fn === 'reinstate_voucher') {
    // As in SQL: a voucher already given back is not given back twice.
    const given = voucher.state === 'redeemed'
    if (given) { voucher.state = 'refunded'; voucher.uses_count-- }
    return Promise.resolve({ data: given ? { id: 'vr1' } : null, error: null })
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
  retrieveRefundablePayment: (...args: unknown[]) => stripePayment(...args),
  retrieveCheckoutSession: async () => ({ status: 'ok', session: { id: 'cs_1', payment_status: 'paid', metadata: null, payment_intent: 'pi_from_session' } }),
}))

const takeBack = vi.fn(async () => {})
vi.mock('@/lib/loyalty/award', () => ({ takeBackPoints: (...a: unknown[]) => takeBack(...(a as [])) }))

import { GET, PATCH, POST } from './route'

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
  voucher = { state: 'redeemed', uses_count: 1 }
  perms = { email: 'manager@x', userId: 'u-1', role: 'staff', permissions: ['Refunds'], isOwner: false }
  stripeRefund.mockReset().mockImplementation(async (_pi: string, amount: number) => ({ id: `re_${amount}`, status: 'succeeded' }))
  stripePayment.mockReset().mockResolvedValue({ status: 'succeeded', receivedPence: 1600, refundablePence: 1600 })
  calls = []
  takeBack.mockClear()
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

  it('takes loyalty points back once the refund succeeds, and again on a replay in case it was missed', async () => {
    const body = JSON.stringify({ order_id: 'o1', reason: 'Wrong item', type: 'full', idempotency_key: 'points-key-123456' })
    const send = () => POST(new NextRequest('http://x', { method: 'POST', body }))
    await send()
    expect(takeBack.mock.calls).toEqual([['o1', 'rf-1']])
    await send()
    expect(takeBack.mock.calls).toEqual([['o1', 'rf-1'], ['o1', 'rf-1']])
  })

  it('leaves the points alone when Stripe gives no money back', async () => {
    stripeRefund.mockResolvedValueOnce({ id: 're_x', status: 'failed' })
    expect((await post({ type: 'full' })).status).toBe(502)
    expect(takeBack).not.toHaveBeenCalled()
  })

  it('believes the webhook when it reported the refund as failed first', async () => {
    stripeRefund.mockImplementationOnce(async () => {
      Object.assign(refunds[0], { status: 'failed', stripe_refund_id: 're_x', error: 'Stripe refund failed: declined' })
      return { id: 're_x', status: 'succeeded' }
    })
    const res = await post({ type: 'full' })
    expect(res.status).toBe(502)
    expect(await res.json()).toEqual({ error: 'Stripe refund failed: declined' })
    expect(takeBack).not.toHaveBeenCalled()
    expect(voucher.state).toBe('redeemed')
  })

  it('a full refund gives the voucher back, once, however often it is asked', async () => {
    const again = { type: 'full', idempotency_key: 'same-key-12345' }
    await post(again)
    expect(voucher).toEqual({ state: 'refunded', uses_count: 0 })
    await post(again)
    await post({ type: 'full' })
    expect(voucher.uses_count).toBe(0)
  })

  it('a partial refund keeps the voucher used, until the parts add up to the whole order', async () => {
    await post({ type: 'custom', amount_pence: 600 })
    expect(voucher).toEqual({ state: 'redeemed', uses_count: 1 })
    await post({ type: 'custom', amount_pence: 1000 })
    expect(voucher.state).toBe('refunded')
  })

  it('a replay finishes giving the voucher back if the first try was cut short', async () => {
    const again = { type: 'full', idempotency_key: 'same-key-12345' }
    await post(again)
    voucher = { state: 'redeemed', uses_count: 1 }
    expect((await (await post(again)).json()).replayed).toBe(true)
    expect(voucher.uses_count).toBe(0)
  })

  it('no money back, no voucher back', async () => {
    stripeRefund.mockResolvedValue({ id: 're_x', status: 'failed' })
    await post({ type: 'full' })
    expect(voucher.state).toBe('redeemed')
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

describe('paid cancelled orders and Stripe as the authority', () => {
  it('a cancelled order that Stripe captured can be refunded', async () => {
    orders[0].status = 'cancelled'
    expect((await post({ type: 'full', reason: 'Order cancelled' })).status).toBe(200)
    expect(stripeRefund).toHaveBeenCalledWith('pi_1', 1600, expect.any(String))
  })

  it('a voided hold (never captured) is refused, nothing claimed', async () => {
    orders[0].status = 'cancelled'
    stripePayment.mockResolvedValue({ status: 'canceled', receivedPence: 0, refundablePence: 0 })
    expect((await post({ type: 'full' })).status).toBe(409)
    expect(refunds).toHaveLength(0)
    expect(stripeRefund).not.toHaveBeenCalled()
  })

  it('money already refunded in Stripe (outside the panel) caps the refund', async () => {
    stripePayment.mockResolvedValue({ status: 'succeeded', receivedPence: 1600, refundablePence: 600 })
    expect((await post({ type: 'full' })).status).toBe(200)
    expect(stripeRefund).toHaveBeenCalledWith('pi_1', 600, expect.any(String))
  })

  it('Stripe unreachable before claiming → 503, nothing claimed', async () => {
    stripePayment.mockRejectedValue(new Error('down'))
    expect((await post({ type: 'full' })).status).toBe(503)
    expect(refunds).toHaveLength(0)
  })

  it('GET ?id returns the order with Stripe’s refundable balance', async () => {
    const res = await GET(new NextRequest('http://x/api/admin/refunds?id=o1'))
    expect(await res.json()).toMatchObject({ order: { id: 'o1' }, stripe: { refundablePence: 1600 } })
  })
})

describe('refunds that failed after Stripe took them on', () => {
  const failed = (over: Row = {}): Row => ({
    id: '11111111-1111-4111-8111-111111111111', order_id: 'o1', amount_pence: 500, status: 'failed', stripe_refund_id: 're_1',
    created_at: '2026-12-20T10:00:00Z', orders: { short_ref: 'ABC123', refunds: [] }, ...over,
  })
  const list = async () => (await (await GET(new NextRequest('http://x/api/admin/refunds?view=failed'))).json()).refunds
  const settle = (id: unknown) => PATCH(new NextRequest('http://x/api/admin/refunds', { method: 'PATCH', body: JSON.stringify({ id }) }))

  it('lists them until staff mark the customer as repaid, and keeps who did', async () => {
    refunds = [failed()]
    expect(await list()).toMatchObject([{ id: failed().id, orders: { short_ref: 'ABC123' } }])
    expect((await settle(failed().id)).status).toBe(200)
    expect(refunds[0]).toMatchObject({ status: 'failed', settled_by: perms!.email, settled_at: expect.any(String) })
    expect(await list()).toEqual([])
    expect((await settle(failed().id)).status).toBe(409)
  })

  it('will not mark a refund that succeeded, or a bad id', async () => {
    refunds = [failed({ status: 'succeeded' })]
    expect((await settle(failed().id)).status).toBe(409)
    expect((await settle('nope')).status).toBe(400)
    expect(refunds[0].settled_at).toBeUndefined()
  })

  it('needs the Refunds permission', async () => {
    refunds = [failed()]
    perms = { email: 'k@x', role: 'staff', permissions: ['Dashboard'], isOwner: false }
    expect((await settle(failed().id)).status).toBe(403)
    expect(refunds[0].settled_at).toBeUndefined()
  })
})

describe('GET order list filters', () => {
  const list = async (qs: string) => (await GET(new NextRequest(`http://x/api/admin/refunds?${qs}`))).json()

  it('excludes only abandoned checkouts and uncaptured holds, and needs a Stripe session', async () => {
    await list('filter=all')
    expect(calls).toContainEqual({ method: 'not', args: ['status', 'in', '(pending,pending_approval)'] })
    expect(calls).toContainEqual({ method: 'not', args: ['stripe_session_id', 'is', null] })
    expect(calls.some((c) => c.method === 'in')).toBe(false) // no status whitelist hiding cancelled
  })

  it('Today starts at UK midnight (BST: 23:00 UTC the day before)', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-07-04T08:00:00Z'))
    try {
      await list('filter=today')
    } finally {
      vi.useRealTimers()
    }
    expect(calls).toContainEqual({ method: 'gte', args: ['created_at', '2026-07-03T23:00:00.000Z'] })
  })

  it('All has no date limit and pages with load-more', async () => {
    orders = Array.from({ length: 51 }, (_, i) => ({ ...orders[0], id: `o${i}` }))
    const first = await list('filter=all')
    expect(calls.some((c) => c.method === 'gte')).toBe(false)
    expect(first.orders).toHaveLength(50)
    expect(first.hasMore).toBe(true)
    const second = await list('filter=all&offset=50')
    expect(second.orders).toHaveLength(1)
    expect(second.hasMore).toBe(false)
  })
})
