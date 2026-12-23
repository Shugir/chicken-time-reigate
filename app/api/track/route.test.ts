import { expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const deal = { deal_id: 'd1', name: 'Bucket', type: 'bundle', savings: 0 }
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from: () => {
      const q = {
        select: () => q, eq: () => q,
        maybeSingle: async () => ({ data: { id: 'o1', driver_id: null, applied_deals: [{ ...deal, boxes: 2, paid: 40 }] }, error: null }),
      }
      return q
    },
  },
}))

import { GET } from './route'

it('keeps the published deal shape: the report’s box count and price stay private', async () => {
  const body = await (await GET(new NextRequest('http://x/api/track?id=o1'))).json()
  expect(body.applied_deals).toEqual([deal])
})
