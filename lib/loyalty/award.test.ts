import { beforeEach, describe, expect, it, vi } from 'vitest'

let order: Record<string, unknown> | null
let ledger: Record<string, unknown>[]
let rpcError: { message: string } | null
const rpc = vi.fn(async () => ({ error: rpcError }))

vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    rpc: (...a: unknown[]) => rpc(...(a as [])),
    from: (table: string) => {
      const q = {
        select: () => q, eq: () => q,
        limit: async () => ({ data: ledger, error: null }),
        maybeSingle: async () => ({ data: table === 'orders' ? order : null, error: null }),
        insert: async (row: Record<string, unknown>) => { ledger.push(row); return { error: null } },
      }
      return q
    },
  },
}))

import { awardOrderPoints } from './award'

beforeEach(() => {
  order = { user_id: 'u1', points_earned: 200 }
  ledger = []
  rpcError = null
  rpc.mockClear()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('awardOrderPoints', () => {
  it('credits the points the order recorded, once', async () => {
    await awardOrderPoints('o1')
    await awardOrderPoints('o1')
    expect(rpc.mock.calls).toEqual([['adjust_loyalty', { uid: 'u1', delta: 200 }]])
    expect(ledger).toEqual([{ user_id: 'u1', order_id: 'o1', points: 200, type: 'earn', note: 'Earned from order' }])
  })

  it.each([['a guest', { user_id: null, points_earned: 0 }], ['no points', { user_id: 'u1', points_earned: 0 }]])('gives nothing for %s', async (_n, row) => {
    order = row
    await awardOrderPoints('o1')
    expect(rpc).not.toHaveBeenCalled()
  })

  it('writes no ledger row when the balance was not changed', async () => {
    rpcError = { message: 'db down' }
    await awardOrderPoints('o1')
    expect(ledger).toEqual([])
  })
})
