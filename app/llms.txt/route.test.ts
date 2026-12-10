import { describe, it, expect, vi, beforeEach } from 'vitest'
import { DEFAULT_MARKETING_SETTINGS, type MarketingSettings } from '@/lib/marketing-settings'
import type { LlmsInput } from '@/lib/seo/llms-txt'

let settings: MarketingSettings

vi.mock('@/lib/marketing-settings-server', () => ({
  getMarketingSettings: async () => settings,
  getStoreBasics: async () => ({ store_address: null, contact_phone: null, contact_email: null, business_hours: null, logo_url: null }),
}))

const input: LlmsInput = {
  siteUrl: 'https://newchickentime.com', name: 'Chicken Time Reigate', summary: 'Fried chicken in Reigate.',
  address: null, phone: null, email: null, hours: null, serviceAreas: ['Reigate'], priceRange: '££',
  cuisines: ['Fried Chicken'], categories: [], deals: [], faqs: [],
}
vi.mock('@/lib/seo/llms-txt-server', () => ({ loadLlmsInput: async () => ({ input, menuItemCount: 0, publishedFaqCount: 0 }) }))

import { GET } from './route'

beforeEach(() => { settings = { ...DEFAULT_MARKETING_SETTINGS } })

describe('GET /llms.txt', () => {
  it('serves markdown when enabled', async () => {
    const res = await GET()
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toBe('text/markdown; charset=utf-8')
    const body = await res.text()
    expect(body).toContain('# Chicken Time Reigate')
    expect(body).toContain('> Fried chicken in Reigate.')
    expect(body).toContain('[Order online](https://newchickentime.com/order)')
  })

  it('is a clean 404 when switched off', async () => {
    settings = { ...DEFAULT_MARKETING_SETTINGS, llms_txt_enabled: false }
    const res = await GET()
    expect(res.status).toBe(404)
    expect(await res.text()).not.toContain('Chicken Time')
  })
})
