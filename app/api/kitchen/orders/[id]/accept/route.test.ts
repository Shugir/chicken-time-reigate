import { beforeEach, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

let outcome: string
const award = vi.fn(async () => {})
vi.mock('next/server', async (original) => ({ ...(await original<object>()), after: (task: () => unknown) => { void task() } }))
vi.mock('@/lib/get-user-permissions', () => ({ getUserPermissions: async () => ({}), hasPermission: () => true }))
vi.mock('@/lib/checkout/confirmation-email', () => ({ sendOrderConfirmation: async () => {} }))
vi.mock('@/lib/kitchen/stripe-adapter', () => ({ livePaymentApi: () => ({}) }))
vi.mock('@/lib/kitchen/stripe-capture', () => ({ settlePayment: async () => ({ outcome, intent: null }) }))
vi.mock('@/lib/reports/stripe-fees', () => ({ recordStripeFee: async () => {} }))
vi.mock('@/lib/pwa/web-push', () => ({ notifyCustomerOrderStatus: async () => {}, schedulePush: () => {} }))
vi.mock('@/lib/loyalty/award', () => ({ awardOrderPoints: (...a: unknown[]) => award(...(a as [])) }))
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from: () => {
      const q = {
        select: () => q, update: () => q, eq: () => q,
        single: async () => ({ data: { id: 'o1', status: 'pending_approval', stripe_payment_intent_id: 'pi_1', stripe_session_id: 'cs_1', user_id: 'u1' }, error: null }),
        maybeSingle: async () => ({ data: { id: 'o1' }, error: null }),
      }
      return q
    },
  },
}))

import { POST } from './route'
const accept = () => POST(new NextRequest('http://x/', { method: 'POST' }), { params: Promise.resolve({ id: 'o1' }) })

beforeEach(() => award.mockClear())

it('gives the customer their points once the card is charged', async () => {
  outcome = 'captured'
  expect((await accept()).status).toBe(200)
  expect(award.mock.calls).toEqual([['o1']])
})

it('gives none when the card could not be charged', async () => {
  outcome = 'uncapturable'
  expect((await accept()).status).toBe(409)
  expect(award).not.toHaveBeenCalled()
})
