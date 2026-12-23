import { describe, expect, it } from 'vitest'
import { runVisibilityAudit, type AuditInput } from './visibility-audit'
import { buildRobots } from '@/lib/seo/robots'
import { DEFAULT_MARKETING_SETTINGS, type MarketingSettings } from '@/lib/marketing-settings'
import type { BusinessHours } from '@/lib/store-status'

const SITE = 'https://newchickentime.com'
const day = { enabled: true, open: '11:00', close: '22:00' }
const hours = { monday: day, tuesday: day, wednesday: day, thursday: day, friday: day, saturday: day, sunday: day } as unknown as BusinessHours

const complete: MarketingSettings = {
  ...DEFAULT_MARKETING_SETTINGS,
  seo_home_title: 'h', seo_home_description: 'h', seo_deals_title: 'd', seo_deals_description: 'd',
  seo_menu_title: 'm', seo_menu_description: 'm',
  business_summary: 'Fried chicken in Reigate.', service_areas: 'Reigate, Redhill',
  og_title: 'Share', og_description: 'Share desc', default_og_image_url: '/og.jpg',
  instagram_url: 'https://www.instagram.com/chickentime',
  whatsapp_enabled: true, whatsapp_number: '447700900123',
  ga4_measurement_id: 'G-ABC12345',
}

const input = (over: Partial<AuditInput> = {}): AuditInput => ({
  siteUrl: SITE,
  maintenanceMode: false,
  settings: complete,
  address: '1 Test Road', phone: '01737 123456', hours,
  robots: buildRobots({ siteUrl: SITE, extraDisallow: [] }),
  sitemapUrls: [SITE, `${SITE}/order`, `${SITE}/deals`, `${SITE}/contact`],
  llmsTxt: '# X\n\n## Opening hours\n\n## Menu\n',
  menuItemCount: 30,
  publishedFaqCount: 5,
  ...over,
})

const status = (r: ReturnType<typeof runVisibilityAudit>, id: string) => r.checks.find((c) => c.id === id)!.status

describe('runVisibilityAudit', () => {
  it('passes every check for a fully configured live site', () => {
    const r = runVisibilityAudit(input())
    expect(r.checks.filter((c) => c.status !== 'pass')).toEqual([])
    expect(r.passed).toBe(r.total)
  })

  it('flags Maintenance Mode as Action Needed with a Store Settings fix link', () => {
    const c = runVisibilityAudit(input({ maintenanceMode: true })).checks.find((x) => x.id === 'site-live')!
    expect(c.status).toBe('action')
    expect(c.fixHref).toBe('/admin/settings')
  })

  it('flags a non-canonical site URL', () => {
    expect(status(runVisibilityAudit(input({ siteUrl: 'http://localhost:3000' })), 'canonical')).toBe('action')
  })

  it('flags blocked AI search bots from the generated robots rules', () => {
    const robots = buildRobots({ siteUrl: SITE, extraDisallow: [], allowAiSearch: false })
    expect(status(runVisibilityAudit(input({ robots })), 'ai-search')).toBe('action')
  })

  it('grades llms.txt: off is action, live but thin is warning', () => {
    expect(status(runVisibilityAudit(input({ llmsTxt: null })), 'llms')).toBe('action')
    expect(status(runVisibilityAudit(input({ llmsTxt: '# X\n' })), 'llms')).toBe('warning')
  })

  it('grades FAQs by published count', () => {
    expect(status(runVisibilityAudit(input({ publishedFaqCount: 0 })), 'faq')).toBe('action')
    expect(status(runVisibilityAudit(input({ publishedFaqCount: 2 })), 'faq')).toBe('warning')
  })

  it('requires real address, phone and hours for the restaurant schema', () => {
    const c = runVisibilityAudit(input({ phone: null, hours: null })).checks.find((x) => x.id === 'schema-nap')!
    expect(c.status).toBe('action')
    expect(c.detail).toContain('phone')
    expect(c.detail).toContain('opening hours')
  })

  it('flags missing sitemap pages and an empty menu', () => {
    const r = runVisibilityAudit(input({ sitemapUrls: [SITE], menuItemCount: 0 }))
    expect(status(r, 'sitemap')).toBe('action')
    expect(status(r, 'schema-menu')).toBe('action')
  })

  it('warns, not fails, on optional social and tracking gaps', () => {
    const r = runVisibilityAudit(input({ settings: DEFAULT_MARKETING_SETTINGS }))
    for (const id of ['open-graph', 'socials', 'whatsapp', 'pixels', 'meta-tags', 'geo-profile']) expect(status(r, id)).toBe('warning')
  })

  it('counts passes per group and overall', () => {
    const r = runVisibilityAudit(input({ maintenanceMode: true }))
    expect(r.passed).toBe(r.total - 1)
    expect(r.groups.seo.passed).toBe(r.groups.seo.total - 1)
    expect(Object.values(r.groups).reduce((n, g) => n + g.total, 0)).toBe(r.total)
  })
})

describe('merchant feed check', () => {
  const feed = { url: 'https://newchickentime.com/feeds/google-merchant.xml', products: 10, deals: 2, promotions: 3, skipped: [], missingDescription: [] }

  it('is absent without feed data and passes with a complete feed', () => {
    expect(runVisibilityAudit(input()).checks.some((c) => c.id === 'merchant-feed')).toBe(false)
    const r = runVisibilityAudit({ ...input(), merchantFeed: feed })
    expect(r.checks.find((c) => c.id === 'merchant-feed')?.status).toBe('pass')
    expect(r.merchantFeed).toEqual(feed)
  })

  it('warns about skipped or undescribed items and flags an empty feed', () => {
    const skipped = [{ kind: 'item' as const, name: 'Dip', reason: 'image' as const }]
    expect(runVisibilityAudit({ ...input(), merchantFeed: { ...feed, skipped } }).checks.find((c) => c.id === 'merchant-feed')?.status).toBe('warning')
    expect(runVisibilityAudit({ ...input(), merchantFeed: { ...feed, products: 0, deals: 0 } }).checks.find((c) => c.id === 'merchant-feed')?.status).toBe('action')
  })
})

describe('merchant feed check names the items to fix', () => {
  it('lists up to 5 names then "and N more", for photos and descriptions', async () => {
    const { nameList } = await import('./visibility-audit')
    expect(nameList(['A', 'B'])).toBe('A, B')
    expect(nameList(['A', 'B', 'C', 'D', 'E', 'F', 'G'])).toBe('A, B, C, D, E and 2 more')
    const skipped = ['W1', 'W2', 'W3', 'W4', 'W5', 'W6'].map((name) => ({ kind: 'item' as const, name, reason: 'image' as const }))
    const r = runVisibilityAudit(input({ merchantFeed: { url: 'u', products: 82, deals: 0, promotions: 0, skipped, missingDescription: ['3 Strips', 'Half Peri'] } }))
    const c = r.checks.find((x) => x.id === 'merchant-feed')!
    expect(c.detail).toContain('Left out, no photo (6): W1, W2, W3, W4, W5 and 1 more.')
    expect(c.detail).toContain('No description (2): 3 Strips, Half Peri.')
    expect(c.fixHref).toBe('/admin')
  })
})
