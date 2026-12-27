import { beforeEach, describe, expect, it, vi } from 'vitest'

// Refund events from Stripe, wherever the refund was made. Points and vouchers run for real
// against the tables below; record_stripe_refund itself is covered by supabase/tests/stripe_refunds.sql.

type Row = Record<string, unknown>
let tables: Record<string, Row[]>
let voucherState: string
let down: string | null
/** What Stripe says each refund is right now, whatever the event says. */
let stripeRefunds: Record<string, Row>
let sessionOrderId: string | null
let event: { type: string; data: { object: { id: string } } }

const order = () => tables.orders[0]
const balance = () => tables.profiles[0].loyalty_points
const refundsOf = (status: string) => tables.refunds.filter((r) => r.status === status)

function from(table: string) {
  const filters: [string, unknown][] = []
  let deleting = false
  const run = () => {
    if (down === table) return { data: null, error: { message: 'down' } }
    const data = tables[table].filter((r) => filters.every(([c, v]) => r[c] === v))
    if (deleting) tables[table] = tables[table].filter((r) => !data.includes(r))
    return { data, error: null }
  }
  const q = {
    select: () => q,
    limit: () => q,
    delete: () => { deleting = true; return q },
    eq: (c: string, v: unknown) => { filters.push([c, v]); return q },
    maybeSingle: async () => { const r = run(); return { ...r, data: r.data?.[0] ?? null } },
    insert: async (row: Row) => {
      if (tables[table].some((r) => r.id === row.id)) return { error: { code: '23505', message: 'duplicate key' } }
      tables[table].push(row)
      return { error: null }
    },
    then: (resolve: (v: unknown) => unknown) => Promise.resolve(run()).then(resolve),
  }
  return q
}

async function rpc(fn: string, a: Row) {
  if (down === fn) return { data: null, error: { message: 'down' } }
  if (fn === 'record_stripe_refund') {
    if (!tables.orders.some((o) => o.id === a.p_order_id)) return { data: null, error: { message: 'RF404: order not found' } }
    const all = tables.refunds
    let row = all.find((r) => r.stripe_refund_id === a.p_stripe_refund_id)
      ?? all.find((r) => r.idempotency_key === a.p_key && !r.stripe_refund_id)
    if (!row) {
      row = { id: `rf-${all.length + 1}`, order_id: a.p_order_id, amount_pence: a.p_amount_pence, refund_type: 'custom', issued_by_email: a.p_issued_by, reason: a.p_reason, created_at: a.p_created_at }
      all.push(row)
    }
    if (!(row.status === 'failed' && row.stripe_refund_id)) Object.assign(row, { status: a.p_status, stripe_refund_id: a.p_stripe_refund_id, error: a.p_error })
    const done = refundsOf('succeeded').reduce((s, r) => s + (r.amount_pence as number), 0)
    Object.assign(order(), { refunded_amount: done / 100, refund_status: done === 0 ? null : done >= 2300 ? 'full' : 'partial' })
    return { data: { ...row }, error: null }
  }
  if (fn === 'take_back_refund_points') {
    // The £20 of food earned 200 points. The real rules are tested in supabase/tests/refund_points.sql.
    const ledger = tables.loyalty_transactions
    if (ledger.some((r) => r.id === a.p_refund_id) || !refundsOf('succeeded').some((r) => r.id === a.p_refund_id)) return { data: 0, error: null }
    const refunded = refundsOf('succeeded').reduce((s, r) => s + (r.amount_pence as number), 0)
    const taken = ledger.filter((r) => r.type === 'admin_debit').reduce((s, r) => s - (r.points as number), 0)
    const points = Math.min(Math.floor(Math.min(refunded / 2000, 1) * 200) - taken, balance() as number)
    if (points <= 0) return { data: 0, error: null }
    ledger.push({ id: a.p_refund_id, user_id: 'u1', order_id: a.p_order_id, points: -points, type: 'admin_debit' })
    tables.profiles[0].loyalty_points = (balance() as number) - points
    return { data: points, error: null }
  }
  if (fn === 'redeem_loyalty_points') tables.profiles[0].loyalty_points = (balance() as number) - (a.cost as number)
  else if (fn === 'reinstate_voucher') voucherState = 'refunded'
  else throw new Error(`unexpected rpc ${fn}`)
  return { data: null, error: null }
}

vi.mock('next/headers', () => ({ headers: async () => new Headers({ 'stripe-signature': 'sig' }) }))
vi.mock('stripe', () => ({ default: class { webhooks = { constructEvent: () => event } } }))
vi.mock('@/lib/checkout/confirmation-email', () => ({ markPaid: async () => true }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => from(t), rpc: (f: string, a: Row) => rpc(f, a) } }))
vi.mock('@/lib/kitchen/stripe-adapter', () => ({
  KITCHEN_REJECT_SOURCE: 'kitchen_reject',
  retrieveCheckoutSession: async () => ({ status: 'not_found' }),
  retrieveStripeRefund: async (id: string) => {
    if (down === 'stripe') throw new Error('stripe down')
    return stripeRefunds[id]
  },
  orderIdOfPayment: async () => sessionOrderId,
}))

import { POST } from './route'

const stripeHas = (id: string, amountPence: number, over: Row = {}) => {
  stripeRefunds[id] = {
    id, amountPence, status: 'succeeded', reason: 'requested_by_customer', failureReason: null,
    createdAt: '2026-12-20T10:00:00.000Z', paymentIntentId: 'pi_1', receivedPence: 2300, metadata: {}, ...over,
  }
}
const send = async (type: string, id: string) => {
  event = { type, data: { object: { id } } }
  return (await POST(new Request('http://x/api/webhook', { method: 'POST', body: '{}' }))).status
}

beforeEach(() => {
  // £20 of food and £3 delivery, which earned 200 points.
  tables = {
    orders: [{ id: 'o1', stripe_payment_intent_id: 'pi_1', total_amount: 23, delivery_fee: 3, refunded_amount: 0, refund_status: null }],
    refunds: [],
    loyalty_transactions: [{ id: 'e1', user_id: 'u1', order_id: 'o1', points: 200, type: 'earn' }],
    profiles: [{ id: 'u1', loyalty_points: 1000 }],
  }
  voucherState = 'redeemed'
  down = null
  stripeRefunds = {}
  sessionOrderId = null
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('/api/webhook refunds', () => {
  it('records a dashboard refund, takes the points back and returns the voucher', async () => {
    stripeHas('re_1', 2300)
    expect(await send('refund.created', 're_1')).toBe(200)
    expect(tables.refunds).toMatchObject([{
      order_id: 'o1', stripe_refund_id: 're_1', amount_pence: 2300, status: 'succeeded',
      issued_by_email: 'Stripe dashboard', created_at: '2026-12-20T10:00:00.000Z',
    }])
    expect(order()).toMatchObject({ refunded_amount: 23, refund_status: 'full' })
    expect(balance()).toBe(800)
    expect(voucherState).toBe('refunded')
  })

  it('counts a refund once however often it is delivered', async () => {
    stripeHas('re_1', 1000)
    for (const type of ['refund.created', 'refund.created', 'refund.updated']) expect(await send(type, 're_1')).toBe(200)
    expect(tables.refunds).toHaveLength(1)
    expect(order().refunded_amount).toBe(10)
    expect(balance()).toBe(900)
  })

  it('parts that add up to the whole order return the voucher only at the end', async () => {
    stripeHas('re_1', 1000)
    stripeHas('re_2', 1300)
    await send('refund.created', 're_1')
    expect(order().refund_status).toBe('partial')
    expect(voucherState).toBe('redeemed')
    await send('refund.created', 're_2')
    expect(order()).toMatchObject({ refunded_amount: 23, refund_status: 'full' })
    expect(voucherState).toBe('refunded')
    expect(balance()).toBe(800)
  })

  it('links a refund made in the app that is still waiting for an answer', async () => {
    tables.refunds.push({ id: 'rf-app', order_id: 'o1', idempotency_key: 'key-1', amount_pence: 2300, refund_type: 'full', status: 'pending', stripe_refund_id: null, issued_by_email: 'manager@x' })
    stripeHas('re_1', 2300, { metadata: { refund_key: 'key-1' } })
    expect(await send('refund.created', 're_1')).toBe(200)
    expect(tables.refunds).toMatchObject([{ id: 'rf-app', status: 'succeeded', stripe_refund_id: 're_1', issued_by_email: 'manager@x' }])
    expect(balance()).toBe(800)
  })

  it('a refund that fails later is undone, and its points are given back once', async () => {
    stripeHas('re_1', 1000)
    await send('refund.created', 're_1')
    expect(balance()).toBe(900)
    stripeHas('re_1', 1000, { status: 'failed', failureReason: 'expired_or_canceled_card' })
    for (const type of ['refund.failed', 'refund.updated']) expect(await send(type, 're_1')).toBe(200)
    expect(tables.refunds).toMatchObject([{ status: 'failed', error: 'Stripe refund failed: expired or canceled card' }])
    expect(order()).toMatchObject({ refunded_amount: 0, refund_status: null })
    expect(balance()).toBe(1000)
  })

  it('failed delivered before created: nothing is refunded', async () => {
    stripeHas('re_1', 2300, { status: 'canceled' })
    await send('refund.failed', 're_1')
    // The late event reads a copy of the refund from before it failed.
    stripeHas('re_1', 2300)
    await send('refund.created', 're_1')
    expect(refundsOf('succeeded')).toHaveLength(0)
    expect(balance()).toBe(1000)
    expect(voucherState).toBe('redeemed')
  })

  it('an update weeks later does not take points the customer has earned since', async () => {
    tables.profiles[0].loyalty_points = 0
    stripeHas('re_1', 2300)
    await send('refund.created', 're_1')
    tables.profiles[0].loyalty_points = 150
    await send('refund.updated', 're_1')
    expect(balance()).toBe(150)
  })

  it('ignores a released card hold: no money was taken', async () => {
    stripeHas('re_1', 2300, { receivedPence: 0, reason: 'expired_uncaptured_charge' })
    expect(await send('refund.created', 're_1')).toBe(200)
    expect(tables.refunds).toHaveLength(0)
  })

  it('leaves the voucher to the kitchen when the kitchen rejected the order', async () => {
    stripeHas('re_1', 2300, { metadata: { source: 'kitchen_reject' } })
    await send('refund.created', 're_1')
    expect(tables.refunds).toMatchObject([{ issued_by_email: 'Kitchen', reason: 'Order cancelled', status: 'succeeded' }])
    expect(voucherState).toBe('redeemed')
  })

  it('finds the order through its Checkout Session when the payment was never saved on it', async () => {
    order().stripe_payment_intent_id = null
    sessionOrderId = 'o1'
    stripeHas('re_1', 500)
    await send('refund.created', 're_1')
    expect(order().refunded_amount).toBe(5)
  })

  it('accepts a refund that belongs to no order', async () => {
    stripeHas('re_1', 500, { paymentIntentId: 'pi_other' })
    expect(await send('refund.created', 're_1')).toBe(200)
    stripeHas('re_2', 500, { paymentIntentId: null })
    expect(await send('refund.created', 're_2')).toBe(200)
    expect(tables.refunds).toHaveLength(0)
  })

  it('accepts a refund whose order has been deleted, so Stripe stops sending it', async () => {
    tables.orders = []
    sessionOrderId = 'gone'
    stripeHas('re_1', 500)
    expect(await send('refund.created', 're_1')).toBe(200)
    expect(tables.refunds).toHaveLength(0)
  })

  it.each(['stripe', 'orders', 'record_stripe_refund', 'take_back_refund_points', 'reinstate_voucher'])('has Stripe try again when %s is down, then finishes', async (part) => {
    stripeHas('re_1', 2300)
    down = part
    expect(await send('refund.created', 're_1')).toBe(500)
    down = null
    expect(await send('refund.created', 're_1')).toBe(200)
    expect(tables.refunds).toHaveLength(1)
    expect(balance()).toBe(800)
    expect(voucherState).toBe('refunded')
  })

  it('tries again when failed points could not be given back', async () => {
    stripeHas('re_1', 1000)
    await send('refund.created', 're_1')
    stripeHas('re_1', 1000, { status: 'failed' })
    down = 'redeem_loyalty_points'
    expect(await send('refund.failed', 're_1')).toBe(500)
    down = null
    expect(await send('refund.failed', 're_1')).toBe(200)
    expect(balance()).toBe(1000)
  })
})
