import { beforeEach, describe, expect, it, vi } from 'vitest'

type Row = Record<string, unknown>
let tables: Record<string, Row[]>
let balance: number
let rpcError: { message: string } | null
const rpc = vi.fn(async (_fn: string, a: { uid: string; cost: number }) => {
  if (!rpcError) balance -= a.cost
  return { data: rpcError ? null : balance, error: rpcError }
})

vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    rpc: (...a: unknown[]) => rpc(...(a as [string, { uid: string; cost: number }])),
    from: (table: string) => {
      const filters: [string, unknown][] = []
      let deleting = false
      let patch: Row | null = null
      const rows = () => tables[table].filter((r) => filters.every(([c, v]) => r[c] === v))
      const q = {
        select: () => q,
        update: (p: Row) => { patch = p; return q },
        delete: () => { deleting = true; return q },
        eq: (c: string, v: unknown) => { filters.push([c, v]); return q },
        maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
        // The primary key refuses a second row with the same id.
        insert: async (row: Row) => {
          if (tables[table].some((r) => r.id === row.id)) return { error: { code: '23505', message: 'duplicate key' } }
          tables[table].push(row)
          return { error: null }
        },
        then: (resolve: (v: unknown) => unknown) => {
          const hit = rows()
          if (patch) for (const r of hit) Object.assign(r, patch)
          if (deleting) tables[table] = tables[table].filter((r) => !hit.includes(r))
          return Promise.resolve({ data: hit, error: null }).then(resolve)
        },
      }
      return q
    },
  },
}))

import { returnReward } from './award'

beforeEach(() => {
  // A 500-point reward spent on a checkout that was never paid.
  tables = {
    orders: [{ id: 'o1', status: 'pending' }],
    loyalty_transactions: [{ id: 't1', user_id: 'u1', order_id: 'o1', points: -500, type: 'reward_redeem', note: 'FREEFRIES' }],
    unlocked_rewards: [
      { id: 'w1', user_id: 'u1', promotion_id: 'p1', order_id: 'o1', used_at: 'now' },
      { id: 'w2', user_id: 'u1', promotion_id: 'p2', order_id: 'o0', used_at: 'before' },
    ],
  }
  balance = 100
  rpcError = null
  rpc.mockClear()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('returnReward', () => {
  it('gives the points back and lets the reward be used again', async () => {
    expect(await returnReward('o1')).toBe(true)
    expect(balance).toBe(600)
    expect(tables.unlocked_rewards.map((r) => r.id)).toEqual(['w2'])
    expect(tables.loyalty_transactions[1]).toEqual({
      id: 'o1', user_id: 'u1', order_id: 'o1', points: 500, type: 'admin_credit', note: 'Reward returned: order not paid',
    })
  })

  // adjust_loyalty would count the points as newly earned and could raise the tier.
  it('does not count the points as earned', async () => {
    await returnReward('o1')
    expect(rpc.mock.calls).toEqual([['redeem_loyalty_points', { uid: 'u1', cost: -500 }]])
  })

  it('returns them once, however often Stripe sends the event', async () => {
    await Promise.all([returnReward('o1'), returnReward('o1')])
    expect(await returnReward('o1')).toBe(true)
    expect(balance).toBe(600)
  })

  it('leaves a paid order alone', async () => {
    tables.orders[0].status = 'preparing'
    expect(await returnReward('o1')).toBe(true)
    expect(balance).toBe(100)
    expect(tables.unlocked_rewards).toHaveLength(2)
  })

  it('does nothing for an order without a reward', async () => {
    tables.loyalty_transactions = []
    expect(await returnReward('o1')).toBe(true)
    expect(rpc).not.toHaveBeenCalled()
  })

  it('hands back a reward that was unlocked earlier, which cost this order nothing', async () => {
    tables.loyalty_transactions[0].points = 0
    expect(await returnReward('o1')).toBe(true)
    expect(rpc).not.toHaveBeenCalled()
    expect(tables.unlocked_rewards[0]).toMatchObject({ id: 'w1', used_at: null, order_id: null })
  })

  it('asks for a retry when the points could not be returned, and the retry works', async () => {
    rpcError = { message: 'db down' }
    expect(await returnReward('o1')).toBe(false)
    expect(tables.loyalty_transactions).toHaveLength(1)
    rpcError = null
    expect(await returnReward('o1')).toBe(true)
    expect(balance).toBe(600)
  })
})
