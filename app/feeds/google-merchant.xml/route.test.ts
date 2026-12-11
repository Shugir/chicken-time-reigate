import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { FeedInput } from '@/lib/seo/merchant-feed'

let load: () => Promise<FeedInput>
vi.mock('@/lib/seo/merchant-feed-server', () => ({ loadMerchantFeedInput: () => load() }))

import { GET } from './route'

const input: FeedInput = {
  siteUrl: 'https://newchickentime.com', brand: 'Chicken Time Reigate', summary: null,
  sources: [{ kind: 'item', id: 'a1', name: 'Wings & Fries', description: 'Six wings', price: 6.5,
    image: '/wings.jpg', available: true, category: 'Wings' }],
}

beforeEach(() => { load = async () => input })

describe('GET /feeds/google-merchant.xml', () => {
  it('serves the RSS feed as XML with a short shared cache', async () => {
    const res = await GET()
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toBe('application/xml; charset=utf-8')
    expect(res.headers.get('Cache-Control')).toBe('public, s-maxage=300, stale-while-revalidate=600')
    const body = await res.text()
    expect(body).toContain('xmlns:g="http://base.google.com/ns/1.0"')
    expect(body).toContain('<g:title>Wings &amp; Fries</g:title>')
    expect(body).toContain('<g:price>6.50 GBP</g:price>')
  })

  it('answers 503, not an empty feed, when the data cannot be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    load = async () => { throw new Error('db down') }
    const res = await GET()
    expect(res.status).toBe(503)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
  })
})
