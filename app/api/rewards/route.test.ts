import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

let tables: Record<string, { data: unknown; error: unknown }>

vi.mock('@supabase/ssr', () => ({
  createServerClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) } }),
}))
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from: (table: string) => {
      const result = tables[table] ?? { data: [], error: null }
      const q: Record<string, unknown> = {}
      for (const m of ['select', 'eq', 'or', 'order', 'limit', 'in']) q[m] = () => q
      q.maybeSingle = async () => result
      q.then = (resolve: (v: unknown) => unknown) => Promise.resolve(result).then(resolve)
      return q
    },
  },
}))

import { GET } from './route'

const get = () => GET(new NextRequest('http://x/api/rewards'))
const promo = (id: string, discount_type: string, discount_value: number, points_cost: number | null) =>
  ({ id, code: id, discount_type, discount_value, min_order_amount: 0, points_cost, min_tier_id: null, reward_config: {}, start_date: null, end_date: null })
const RATES = { points_per_pound_earned: 10, points_per_pound_spent: 120 }

beforeEach(() => {
  tables = {
    loyalty_rates: { data: RATES, error: null },
    profiles: { data: { loyalty_points: 500, lifetime_points_earned: 500, current_tier_id: null }, error: null },
    promotions: { data: [promo('FIVER', 'flat', 5, 50), promo('TENTH', 'percentage', 10, 400), promo('BROKEN', 'free_delivery', 0, null)], error: null },
  }
})

describe('GET /api/rewards', () => {
  it('shows money-off rewards at the current rate, with eligibility to match', async () => {
    const body = await (await get()).json()
    expect(body.rates).toEqual(RATES)
    expect(body.rewards.map((r: Record<string, unknown>) => [r.id, r.points_cost, r.status, r.points_needed])).toEqual([
      ['TENTH', 400, 'eligible', 0],
      ['FIVER', 600, 'unaffordable', 100],
    ])
  })

  it('fails rather than showing prices it cannot be sure of', async () => {
    tables.loyalty_rates = { data: null, error: { message: 'down' } }
    expect((await get()).status).toBe(500)
  })
})
