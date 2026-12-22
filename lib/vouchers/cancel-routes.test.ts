import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

// Both ways the shop cancels an order give the voucher back unless staff opt out.
let rpcError: unknown = null
let stripeFails = false
const rpc = vi.fn(async () => ({ data: rpcError ? null : { id: 'r1' }, error: rpcError }))

vi.mock('next/headers', () => ({ cookies: async () => ({ getAll: () => [] }) }))
vi.mock('@supabase/ssr', () => ({ createServerClient: () => ({ auth: { getUser: async () => ({ data: { user: { email: 'a@b.test' } } }) } }) }))
vi.mock('@/lib/get-user-permissions', () => ({ getUserPermissions: async () => ({}), hasPermission: () => true }))
vi.mock('@/lib/driver/assignment-ping', () => ({ pingDrivers: async () => {} }))
vi.mock('@/lib/pwa/web-push', () => ({ pushForOrderUpdate: () => {} }))
vi.mock('@/lib/kitchen/stripe-adapter', () => ({ livePaymentApi: () => ({}) }))
vi.mock('@/lib/kitchen/stripe-capture', () => ({ settlePayment: async () => { if (stripeFails) throw new Error('declined') } }))
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    rpc: (...a: unknown[]) => rpc(...(a as [])),
    from(table: string) {
      const row = table === 'staff_permissions' ? { role: 'owner' }
        : { id: 'o1', status: 'pending_approval', stripe_payment_intent_id: 'pi_1', driver_id: null }
      const q: Record<string, unknown> = {}
      for (const m of ['select', 'eq', 'update']) q[m] = () => q
      q.single = q.maybeSingle = async () => ({ data: row, error: null })
      q.then = (resolve: (r: unknown) => unknown) => resolve({ data: null, error: null })
      return q
    },
  },
}))

import { PATCH } from '@/app/api/admin/dispatch/route'
import { POST } from '@/app/api/kitchen/orders/[id]/reject/route'

const request = (body: unknown) => new NextRequest('http://x/', { method: 'POST', body: JSON.stringify(body) })
const routes = {
  'dispatch cancel': (extra: object) => PATCH(request({ order_id: 'o1', action: 'cancel', ...extra })),
  'kitchen reject': (extra: object) => POST(request({ reason: 'Too busy', ...extra }), { params: Promise.resolve({ id: 'o1' }) }),
}

beforeEach(() => { rpcError = null; stripeFails = false; rpc.mockClear(); vi.spyOn(console, 'error').mockImplementation(() => {}) })

describe.each(Object.entries(routes))('%s', (_name, cancel) => {
  it('gives the voucher back by default', async () => {
    expect(await (await cancel({})).json()).toEqual({ success: true, voucher_reinstated: true })
    expect(rpc.mock.calls).toEqual([['reinstate_voucher', { p_order_id: 'o1' }]])
  })

  it('leaves it spent when staff opt out', async () => {
    expect(await (await cancel({ reinstate_voucher: false })).json()).toEqual({ success: true, voucher_reinstated: false })
    expect(rpc).not.toHaveBeenCalled()
  })

  it('still cancels when the voucher cannot be given back', async () => {
    rpcError = { message: 'down' }
    const res = await cancel({})
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ success: true, voucher_reinstated: false })
  })
})

it('does nothing to the voucher for other dispatch actions, or when the card release fails', async () => {
  await PATCH(request({ order_id: 'o1', action: 'delivered' }))
  stripeFails = true
  expect((await routes['kitchen reject']({})).status).toBe(502)
  expect(rpc).not.toHaveBeenCalled()
})
