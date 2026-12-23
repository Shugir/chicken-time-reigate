import { describe, expect, it, vi } from 'vitest'

let row: Record<string, unknown> = {}
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: { from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: row, error: null }) }) }) }) },
}))

import { GET } from './route'

describe('GET /api/store-settings order mode', () => {
  it.each([
    ['both', true, 'both'], ['delivery_only', true, 'delivery_only'],
    ['collection_only', true, 'collection_only'], ['disabled', false, 'disabled'],
    // Either switch alone pauses the shop.
    ['disabled', true, 'disabled'], ['both', false, 'disabled'],
  ])('%s with accepting=%s reads as %s', async (order_mode, is_accepting_orders, expected) => {
    row = { order_mode, is_accepting_orders, business_hours: null, holidays: null }
    const open = expected !== 'disabled'
    expect(await (await GET()).json()).toMatchObject({
      order_mode: expected, is_accepting_orders: open, isCurrentlyOpen: open,
      closedReason: open ? '' : 'Online ordering is paused right now',
    })
  })
})
