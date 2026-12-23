import { describe, expect, it } from 'vitest'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { runVisibilityAudit, type AuditInput } from './visibility-audit'
import { DEFAULT_MARKETING_SETTINGS } from '@/lib/marketing-settings'

/**
 * Every /admin link the AI Visibility Check and the marketing screens hand staff
 * must open a real page. A Fix button that 404s (the old /admin/menu) cannot ship.
 */
const pageExists = (href: string) => {
  const path = href.split(/[?#]/)[0].replace(/\/$/, '')
  return existsSync(join(process.cwd(), 'app', path, 'page.tsx'))
}

// Everything off or empty, so every check that can carry a Fix link is a failing one.
const worst: AuditInput = {
  siteUrl: 'https://x.test',
  maintenanceMode: true,
  settings: { ...DEFAULT_MARKETING_SETTINGS, ai_search_crawlers_enabled: false } as never,
  address: null, phone: null, hours: null as never,
  robots: { rules: [{ userAgent: '*', disallow: '/' }] },
  sitemapUrls: [],
  llmsTxt: '',
  menuItemCount: 0,
  publishedFaqCount: 0,
  merchantFeed: { url: 'https://x.test/feeds/google-merchant.xml', products: 0, deals: 0, promotions: 0, skipped: [], missingDescription: [] },
}

describe('admin links in the visibility audit and marketing screens', () => {
  it('every audit Fix link opens an existing admin page', () => {
    const hrefs = runVisibilityAudit(worst).checks.map((c) => c.fixHref).filter((h): h is string => !!h)
    expect(hrefs.length).toBeGreaterThan(5)
    const admin = hrefs.filter((h) => h.startsWith('/admin'))
    expect(admin.filter((h) => !pageExists(h))).toEqual([])
  })

  it('every literal /admin href in the marketing components opens an existing page', () => {
    const dir = join(process.cwd(), 'components/admin/marketing')
    const hrefs = readdirSync(dir)
      .filter((f) => f.endsWith('.tsx') && !f.endsWith('.test.tsx'))
      .flatMap((f) => [...readFileSync(join(dir, f), 'utf8').matchAll(/href=["'{`]+(\/admin[^"'`}\s]*)/g)].map((m) => m[1]))
    expect(hrefs.length).toBeGreaterThan(0)
    expect(hrefs.filter((h) => !pageExists(h))).toEqual([])
  })

  it('the old /admin/menu list route really is absent, so the check above would catch it', () => {
    expect(pageExists('/admin/menu')).toBe(false)
    expect(pageExists('/admin')).toBe(true)
  })
})
