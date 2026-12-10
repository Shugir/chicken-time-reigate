import { describe, it, expect, vi, beforeEach } from 'vitest'
import { DEFAULT_MARKETING_SETTINGS } from '@/lib/marketing-settings'
import { EMPTY_PUBLIC_MARKETING } from '@/lib/marketing/public'

const getMarketingSettings = vi.fn()
vi.mock('@/lib/marketing-settings-server', () => ({ getMarketingSettings: () => getMarketingSettings() }))

import { GET } from './route'

beforeEach(() => { getMarketingSettings.mockReset() })

describe('GET /api/marketing/public', () => {
  it('returns the public slice with the CDN cache header', async () => {
    getMarketingSettings.mockResolvedValue({
      ...DEFAULT_MARKETING_SETTINGS,
      instagram_url: 'https://instagram.com/ct', legal_name: 'Hidden Ltd',
    })
    const res = await GET()
    expect(res.status).toBe(200)
    expect(res.headers.get('Cache-Control')).toBe('public, s-maxage=60, stale-while-revalidate=300')
    const body = await res.json()
    expect(body.socials).toEqual([{ platform: 'instagram', label: 'Instagram', url: 'https://instagram.com/ct' }])
    expect(JSON.stringify(body)).not.toContain('Hidden Ltd')
  })

  it('degrades to the empty shape with 200 when the read throws', async () => {
    getMarketingSettings.mockRejectedValue(new Error('db down'))
    const res = await GET()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(EMPTY_PUBLIC_MARKETING)
  })

  it('degrades to the empty shape when the row is malformed', async () => {
    getMarketingSettings.mockResolvedValue(null)
    const res = await GET()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(EMPTY_PUBLIC_MARKETING)
  })
})
