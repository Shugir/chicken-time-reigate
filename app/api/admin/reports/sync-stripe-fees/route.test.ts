import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

let perms: { email: string; role: string; permissions: string[]; isOwner: boolean } | null
let rows: { id: string; stripe_payment_intent_id: string }[]
let calls: { method: string; args: unknown[] }[]
const sync = vi.fn()

vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from: () => {
      const rec = (m: string) => (...a: unknown[]) => { calls.push({ method: m, args: a }); return q }
      const q: Record<string, unknown> = {
        select: rec('select'), is: rec('is'), not: rec('not'), or: rec('or'), gte: rec('gte'), lt: rec('lt'), order: rec('order'),
        limit: (n: number) => { calls.push({ method: 'limit', args: [n] }); return Promise.resolve({ data: rows.slice(0, n), error: null }) },
      }
      return q
    },
  },
}))
vi.mock('@/lib/get-user-permissions', async (orig) => ({
  ...(await orig<typeof import('@/lib/get-user-permissions')>()),
  getUserPermissions: async () => perms,
}))
vi.mock('@/lib/reports/stripe-fees', () => ({ syncOrderFee: (...a: unknown[]) => sync(...a) }))

import { POST, SYNC_BATCH } from './route'

const post = (b: unknown) => POST(new NextRequest('http://x/api/admin/reports/sync-stripe-fees', { method: 'POST', body: JSON.stringify(b) }))
const range = { from: '2026-07-01', to: '2026-07-31' }

beforeEach(() => {
  perms = { email: 'm@x', role: 'staff', permissions: ['Reports'], isOwner: false }
  rows = [{ id: 'o1', stripe_payment_intent_id: 'pi_1' }, { id: 'o2', stripe_payment_intent_id: 'pi_2' }, { id: 'o3', stripe_payment_intent_id: 'pi_3' }]
  calls = []
  sync.mockReset()
})

describe('POST /api/admin/reports/sync-stripe-fees', () => {
  it('401 signed out, 403 without Reports, Stripe never called', async () => {
    perms = null
    expect((await post(range)).status).toBe(401)
    perms = { email: 'k@x', role: 'staff', permissions: ['Kitchen', 'Refunds'], isOwner: false }
    expect((await post(range)).status).toBe(403)
    expect(sync).not.toHaveBeenCalled()
  })

  it('400 on a missing or reversed range', async () => {
    expect((await post({})).status).toBe(400)
    expect((await post({ from: '2026-07-31', to: '2026-07-01' })).status).toBe(400)
    expect((await post({ from: '2026-02-30', to: '2026-03-01' })).status).toBe(400)
  })

  it('only looks at paid orders with no fee yet, in the London-day range', async () => {
    sync.mockResolvedValue(true)
    await post(range)
    expect(calls).toEqual(expect.arrayContaining([
      { method: 'is', args: ['stripe_fee_pence', null] },
      { method: 'not', args: ['stripe_payment_intent_id', 'is', null] },
      { method: 'not', args: ['status', 'in', '(pending,pending_approval)'] },
      // Cancelled only when charged first (accepted, or since refunded): Stripe keeps its fee.
      { method: 'or', args: ['status.neq.cancelled,accepted_at.not.is.null,refunded_amount.gt.0'] },
      { method: 'gte', args: ['created_at', '2026-06-30T23:00:00.000Z'] },
      { method: 'lt', args: ['created_at', '2026-07-31T23:00:00.000Z'] },
    ]))
  })

  it('backfills each order from Stripe and reports synced, missing and failed separately', async () => {
    sync.mockImplementation(async (id: string) => {
      if (id === 'o2') return false
      if (id === 'o3') throw new Error('rate limited')
      return true
    })
    const res = await post(range)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ checked: 3, synced: 1, noFee: 1, failed: [{ id: 'o3', error: 'rate limited' }], remaining: false })
    expect(sync.mock.calls).toEqual([['o1', 'pi_1'], ['o2', 'pi_2'], ['o3', 'pi_3']])
  })

  it('works in batches and says when more remain', async () => {
    rows = Array.from({ length: SYNC_BATCH + 5 }, (_, i) => ({ id: `o${i}`, stripe_payment_intent_id: `pi_${i}` }))
    sync.mockResolvedValue(true)
    const json = await (await post(range)).json()
    expect(json).toMatchObject({ checked: SYNC_BATCH, synced: SYNC_BATCH, remaining: true })
    expect(sync).toHaveBeenCalledTimes(SYNC_BATCH)
  })
})
