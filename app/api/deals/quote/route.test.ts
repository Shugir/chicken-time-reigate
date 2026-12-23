import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ rows: {} as Record<string, unknown[]> }))
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from: (table: string) => ({
      select: () => ({ in: async () => ({ data: h.rows[table] }), eq: async () => ({ data: h.rows[table] }) }),
    }),
  },
}))
vi.mock('@/lib/pricing/price-booster-server', () => ({ loadActiveBooster: async () => null }))

import { POST } from './route'

const quote = async (body: object) =>
  (await POST(new Request('http://localhost/api/deals/quote', { method: 'POST', body: JSON.stringify(body) }) as never)).json()

const items = [{ menu_item_id: 'burger', quantity: 1 }, { menu_item_id: 'fries', quantity: 1 }]
const deal = {
  id: 'd1', type: 'bundle', name: 'Burger Meal', is_active: true, available_from: null as string | null, available_until: null,
  config: { price: 7, groups: [
    { label: 'Burger', item_ids: ['burger'], min_qty: 1, max_qty: 1 },
    { label: 'Fries', item_ids: ['fries'], min_qty: 1, max_qty: 1 },
  ] },
}

describe('POST /api/deals/quote', () => {
  beforeEach(() => {
    h.rows = {
      menu_items: [
        { id: 'burger', name: 'Burger', price: 6, category: 'burgers', is_available: true },
        { id: 'fries', name: 'Fries', price: 2.5, category: 'sides', is_available: true },
      ],
      deals: [deal],
    }
  })

  it('names the deal that loose items complete', async () => {
    const res = await quote({ items, pins: [], match_loose: true })
    expect(res.totalDiscount).toBe(1.5)
    expect(res.applied).toMatchObject([{ deal_id: 'd1', name: 'Burger Meal', savings: 1.5 }])
  })

  it('ignores a deal that has not started', async () => {
    h.rows.deals = [{ ...deal, available_from: '2999-01-01T00:00:00Z' }]
    expect((await quote({ items, pins: [], match_loose: true })).totalDiscount).toBe(0)
  })

  it('finds no extra deal in a cart priced by its boxes', async () => {
    const pins = [{ item_ids: ['burger', 'fries'], price: 8 }]
    expect(await quote({ items, pins, match_loose: true })).toMatchObject({ applied: [], totalDiscount: 0.5 })
  })
})
