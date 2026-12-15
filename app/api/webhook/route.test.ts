import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// The Stripe webhook must answer 200 whatever Web Push does: missing keys, a push service
// that throws, or a helper that rejects. Push runs after the response and swallows errors.

const sendNotification = vi.fn()
vi.mock('web-push', () => ({ default: { sendNotification: (...a: unknown[]) => sendNotification(...a) } }))

vi.mock('next/headers', () => ({ headers: async () => new Headers({ 'stripe-signature': 'sig' }) }))
vi.mock('stripe', () => ({
  default: class {
    webhooks = {
      constructEvent: () => ({ type: 'checkout.session.completed', data: { object: { id: 'cs_1', metadata: { order_id: 'o1' } } } }),
    }
  },
}))
vi.mock('@/lib/kitchen/webhook-transition', () => ({
  applyPaidTransition: async (_s: unknown, update: (id: string, u: Record<string, unknown>) => Promise<void>) =>
    update('o1', { status: 'pending_approval' }),
}))

const flipped = { id: '11111111-2222-3333-4444-555555abcdef', user_id: null, status: 'pending_approval', stripe_payment_intent_id: 'pi_1', total_amount: 12, order_type: 'delivery' }
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from: (table: string) => {
      const q: Record<string, unknown> = {}
      for (const m of ['update', 'eq', 'in', 'delete']) q[m] = () => q
      q.select = () => (table === 'orders'
        ? Promise.resolve({ data: [flipped], error: null })
        : q)
      q.then = (resolve: (v: unknown) => unknown) => Promise.resolve({
        data: [{ endpoint: 'https://fcm.googleapis.com/fcm/send/k1', p256dh: 'p', auth: 'a', role: 'kitchen' }],
        error: null,
      }).then(resolve)
      return q
    },
  },
}))

import { POST } from './route'
import * as webPush from '@/lib/pwa/web-push'

const call = () => POST(new Request('http://x/api/webhook', { method: 'POST', body: '{}' }))
const settle = () => new Promise((r) => setTimeout(r, 10))

beforeEach(() => {
  sendNotification.mockReset()
  vi.stubEnv('NEXT_PUBLIC_VAPID_PUBLIC_KEY', 'BPub')
  vi.stubEnv('VAPID_PRIVATE_KEY', 'priv')
})
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks() })

describe('/api/webhook with Web Push', () => {
  it('sends the staff new-order alert after a paid order', async () => {
    sendNotification.mockResolvedValue({ statusCode: 201 })
    const res = await call()
    expect(res.status).toBe(200)
    await settle()
    expect(sendNotification).toHaveBeenCalledTimes(1)
    expect(JSON.parse(sendNotification.mock.calls[0][1] as string).title).toBe('New order #ABCDEF')
  })

  it('still returns 200 when the push service throws', async () => {
    sendNotification.mockImplementation(() => { throw new Error('push service down') })
    const res = await call()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ received: true })
    await settle()
  })

  it('still returns 200 when the notify helper itself rejects', async () => {
    vi.spyOn(webPush, 'notifyStaffNewOrder').mockRejectedValue(new Error('boom'))
    const res = await call()
    expect(res.status).toBe(200)
    await settle()
  })

  it('still returns 200 with no VAPID keys, and sends nothing', async () => {
    vi.stubEnv('VAPID_PRIVATE_KEY', '')
    const res = await call()
    expect(res.status).toBe(200)
    await settle()
    expect(sendNotification).not.toHaveBeenCalled()
  })
})
