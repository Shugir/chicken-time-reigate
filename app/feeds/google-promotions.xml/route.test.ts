import { describe, expect, it, vi } from 'vitest'

const load = vi.fn()
vi.mock('@/lib/seo/merchant-feed-server', () => ({ loadMerchantFeedInput: () => load() }))

import { GET } from './route'

const promotion = {
  id: 'deal_1_110_0', dealId: '1', title: '£1.10 off Burger + Fries', saving: 1.1, itemIds: ['item-1'],
  start: new Date('2026-12-01T00:00:00Z'), end: new Date('2027-05-29T23:59:59Z'),
}

describe('GET /feeds/google-promotions.xml', () => {
  it('serves the promotions as XML', async () => {
    load.mockResolvedValue({ siteUrl: 'https://x.test', brand: 'CT', promotions: [promotion] })
    const res = await GET()
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toBe('application/xml; charset=utf-8')
    expect(await res.text()).toContain('<g:promotion_id>deal_1_110_0</g:promotion_id>')
  })

  it('answers 503 when there is nothing to list, so running promotions are not ended', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    load.mockResolvedValue({ siteUrl: 'https://x.test', brand: 'CT', promotions: [] })
    expect((await GET()).status).toBe(503)
  })
})
