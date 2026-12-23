import { beforeEach, describe, expect, it, vi } from 'vitest'

// The webhook and the customer's return page, run for real against one in-memory order.
// The customer may close the tab after paying, so either path alone must be enough, and
// both together must never repeat a side effect.

type Row = Record<string, unknown> & { id: string; status: string }
let order: Row
let voucher: { state: string; uses: number }
let ledger: Record<string, unknown>[]
let updateError: { message: string } | null
let stripeDown: boolean
let payment: { payment_status: string; intentStatus: string }

const rpc = vi.fn(async (name: string) => {
  // Same rule as the commit_voucher function: only a hold is ever spent.
  if (name === 'commit_voucher' && voucher.state === 'reserved') voucher = { state: 'redeemed', uses: voucher.uses + 1 }
  return { data: null, error: null }
})

vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    rpc: (...a: unknown[]) => rpc(...(a as [string])),
    from: (table: string) => {
      const filters: Array<[string, unknown]> = []
      let patch: Record<string, unknown> | null = null
      const run = () => {
        if (table === 'loyalty_transactions') return { data: ledger, error: null }
        if (table === 'store_settings') return { data: [{ auto_accept_orders: false }], error: null }
        if (patch && updateError) return { data: null, error: updateError }
        const hit = filters.every(([k, v]) => order[k] === v)
        if (hit && patch) order = { ...order, ...patch }
        return { data: hit ? [{ ...order }] : [], error: null }
      }
      const q = {
        select: () => q,
        insert: async (row: Record<string, unknown>) => { ledger.push(row); return { error: null } },
        limit: () => q,
        update: (p: Record<string, unknown>) => { patch = p; return q },
        eq: (k: string, v: unknown) => { filters.push([k, v]); return q },
        maybeSingle: async () => { const r = run(); return { data: r.data?.[0] ?? null, error: r.error } },
        then: (resolve: (v: unknown) => unknown) => Promise.resolve(run()).then(resolve),
      }
      return q
    },
  },
}))

const metadata = { orderId: 'o1', voucher: '000000000018' }
vi.mock('next/headers', () => ({ headers: async () => new Headers({ 'stripe-signature': 'sig' }) }))
vi.mock('stripe', () => ({
  default: class {
    static errors = { StripeInvalidRequestError: class extends Error {} }
    // Event payloads are never expanded: the intent is a bare id with no status.
    webhooks = {
      constructEvent: () => ({
        type: 'checkout.session.completed',
        data: { object: { id: 'cs_1', payment_status: payment.payment_status, payment_intent: 'pi_1', metadata } },
      }),
    }
    checkout = {
      sessions: {
        retrieve: async () => {
          if (stripeDown) throw new Error('stripe down')
          return { id: 'cs_1', payment_status: payment.payment_status, payment_intent: { id: 'pi_1', status: payment.intentStatus }, metadata }
        },
      },
    }
  },
}))

vi.mock('next/server', async (original) => ({ ...(await original<object>()), after: (task: () => unknown) => { void task() } }))
const staffPush = vi.fn(async () => {})
vi.mock('@/lib/pwa/web-push', () => ({
  notifyStaffNewOrder: (...a: unknown[]) => staffPush(...(a as [])),
  schedulePush: (task: () => unknown) => { void task() },
}))
const email = vi.fn(async () => {})
vi.mock('@/lib/email', () => ({ sendOrderConfirmedEmail: (...a: unknown[]) => email(...(a as [])) }))
const fee = vi.fn(async () => {})
vi.mock('@/lib/reports/stripe-fees', () => ({ recordStripeFee: (...a: unknown[]) => fee(...(a as [])) }))

vi.stubEnv('STRIPE_SECRET_KEY', 'sk_test_x')
const { POST: webhookPost } = await import('./route')
const { POST: confirmPost } = await import('../checkout/confirm/route')

const webhook = () => webhookPost(new Request('http://x/api/webhook', { method: 'POST', body: '{}' }))
const returnPage = (sessionId = 'cs_1') =>
  confirmPost(new Request('http://x/api/checkout/confirm', {
    method: 'POST', body: JSON.stringify({ orderId: 'o1', sessionId }),
  }) as never)
const settle = () => new Promise((r) => setTimeout(r, 5))

const manual = { payment_status: 'unpaid', intentStatus: 'requires_capture' }
const automatic = { payment_status: 'paid', intentStatus: 'succeeded' }

beforeEach(() => {
  order = {
    id: 'o1', status: 'pending', stripe_session_id: 'cs_1', stripe_payment_intent_id: null, user_id: 'u1',
    customer_name: 'Sam', customer_email: 'sam@b.test', total_amount: 12, points_earned: 120, delivery_address: null, order_items: [],
  }
  voucher = { state: 'reserved', uses: 0 }
  ledger = []
  updateError = null
  stripeDown = false
  payment = manual
  for (const f of [rpc, staffPush, email, fee]) f.mockClear()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe.each([
  // Manual capture: the one customer email waits for the kitchen's Accept.
  { name: 'manual capture', stripe: manual, status: 'pending_approval', emails: 0 },
  { name: 'automatic capture', stripe: automatic, status: 'preparing', emails: 1 },
])('paid order, $name', ({ stripe, status, emails }) => {
  const paths: Array<[string, () => Promise<Response[]>]> = [
    ['tab closed: webhook only', async () => [await webhook()]],
    ['return page only', async () => [await returnPage()]],
    ['webhook, then return page', async () => [await webhook(), await returnPage()]],
    ['return page, then webhook', async () => [await returnPage(), await webhook()]],
    ['both at once', () => Promise.all([webhook(), returnPage()])],
    ['webhook delivered twice', async () => [await webhook(), await webhook()]],
  ]

  it.each(paths)('%s reaches the kitchen once', async (_name, run) => {
    payment = stripe
    const responses = await run()
    await settle()

    expect(responses.map((r) => r.status)).toEqual(responses.map(() => 200))
    expect(order).toMatchObject({ status, stripe_payment_intent_id: 'pi_1' })
    expect(voucher).toEqual({ state: 'redeemed', uses: 1 })
    expect(staffPush).toHaveBeenCalledTimes(1)
    expect(email).toHaveBeenCalledTimes(emails)
    expect(fee).toHaveBeenCalledTimes(emails)
    // Points follow the money: once when it is taken, none while the card is only held.
    expect(rpc.mock.calls.filter(([name]) => name === 'adjust_loyalty')).toEqual(
      emails ? [['adjust_loyalty', { uid: 'u1', delta: 120 }]] : [])
    expect(ledger).toEqual(emails ? [expect.objectContaining({ user_id: 'u1', order_id: 'o1', points: 120, type: 'earn' })] : [])
  })
})

describe('webhook safety', () => {
  it('leaves an order alone when the card holds no money', async () => {
    payment = { payment_status: 'unpaid', intentStatus: 'canceled' }
    expect((await webhook()).status).toBe(200)
    expect(order.status).toBe('pending')
    expect(staffPush).not.toHaveBeenCalled()
  })

  it('does not reopen an order the kitchen already accepted', async () => {
    order.status = 'ready'
    expect((await webhook()).status).toBe(200)
    expect(order.status).toBe('ready')
    expect(staffPush).not.toHaveBeenCalled()
  })

  it('asks Stripe to retry when the hold could not be checked, then recovers', async () => {
    stripeDown = true
    expect((await webhook()).status).toBe(500)
    expect(order.status).toBe('pending')
    stripeDown = false
    expect((await webhook()).status).toBe(200)
    expect(order.status).toBe('pending_approval')
  })

  it('asks Stripe to retry when the order could not be saved', async () => {
    payment = automatic
    updateError = { message: 'db down' }
    expect((await webhook()).status).toBe(500)
    expect((await returnPage()).status).toBe(500)
    updateError = null
    expect((await webhook()).status).toBe(200)
    expect(order.status).toBe('preparing')
    expect(staffPush).toHaveBeenCalledTimes(1)
  })
})

describe('return page after the webhook', () => {
  it('reports where the order is now', async () => {
    await webhook()
    order.status = 'ready'
    expect(await (await returnPage()).json()).toEqual({ ok: true, orderId: 'o1', status: 'ready' })
  })

  it('still refuses a session that is not this order’s', async () => {
    order.status = 'ready'
    order.stripe_session_id = 'cs_other'
    const res = await returnPage()
    expect(res.status).toBe(409)
    expect((await res.json()).reason).toBe('session_mismatch')
  })
})
