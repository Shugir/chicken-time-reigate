import { describe, expect, it } from 'vitest'
import { buildSitemapEntries, STATIC_ROUTES } from './sitemap'

const DEAL = (over: Partial<{
  id: string; name: string; slug: string | null; section_id: string | null;
  category_id: string | null; is_active: boolean; type: string
}> = {}) => ({
  id: 'deal-1', name: 'Family Feast', slug: 'family-feast',
  section_id: 'sec-1', category_id: 'cat-1', is_active: true, type: 'bundle',
  ...over,
})

const TREE = [
  {
    id: 'sec-1', slug: 'chicken-buckets', is_active: true,
    categories: [
      {
        id: 'cat-1', slug: 'buckets', is_active: true,
        deals: [DEAL()],
      },
    ],
  },
]

const base = {
  siteUrl: 'https://newchickentime.com',
  sections: TREE as never,
  deals: [DEAL()] as never,
  now: new Date('2026-11-27T10:00:00Z'),
}

describe('buildSitemapEntries', () => {
  it('always includes every static public route', () => {
    const entries = buildSitemapEntries({ ...base, sections: [] })
    const urls = entries.map((e) => e.url)
    for (const route of STATIC_ROUTES) {
      expect(urls).toContain(`https://newchickentime.com${route.path === '/' ? '' : route.path}`)
    }
  })

  it('never includes admin, kitchen, account, checkout or api routes', () => {
    const urls = buildSitemapEntries({ ...base, sections: [] }).map((e) => e.url)
    expect(urls.some((u) => /\/admin|\/kitchen|\/account|\/checkout|\/api|\/driver|\/sign-/.test(u))).toBe(false)
  })

  it('adds one entry per active deal', () => {
    const urls = buildSitemapEntries(base).map((e) => e.url)
    expect(urls).toContain('https://newchickentime.com/order/deal/deal-1')
  })

  it('excludes an inactive deal', () => {
    const sections = [{ ...TREE[0], categories: [{ ...TREE[0].categories[0], deals: [DEAL({ is_active: false })] }] }]
    const urls = buildSitemapEntries({ ...base, sections: sections as never }).map((e) => e.url)
    expect(urls).not.toContain('https://newchickentime.com/order/deal/deal-1')
  })

  it('excludes every deal under an inactive section', () => {
    const sections = [{ ...TREE[0], is_active: false }]
    const urls = buildSitemapEntries({ ...base, sections: sections as never }).map((e) => e.url)
    expect(urls).not.toContain('https://newchickentime.com/order/deal/deal-1')
  })

  it('excludes every deal under an inactive category', () => {
    const sections = [{ ...TREE[0], categories: [{ ...TREE[0].categories[0], is_active: false }] }]
    const urls = buildSitemapEntries({ ...base, sections: sections as never }).map((e) => e.url)
    expect(urls).not.toContain('https://newchickentime.com/order/deal/deal-1')
  })

  it('deduplicates a deal that appears twice', () => {
    const sections = [{ ...TREE[0], categories: [{ ...TREE[0].categories[0], deals: [DEAL(), DEAL()] }] }]
    const urls = buildSitemapEntries({ ...base, sections: sections as never }).map((e) => e.url)
    expect(urls.filter((u) => u.endsWith('/order/deal/deal-1'))).toHaveLength(1)
  })

  it('stamps lastModified on every entry', () => {
    const entries = buildSitemapEntries({ ...base, sections: [] })
    expect(entries.every((e) => e.lastModified instanceof Date)).toBe(true)
  })

  it('gives the homepage the highest priority', () => {
    const home = buildSitemapEntries({ ...base, sections: [] }).find(
      (e) => e.url === 'https://newchickentime.com',
    )
    expect(home?.priority).toBe(1)
  })

  it('produces a changeFrequency for every entry', () => {
    const entries = buildSitemapEntries({ ...base, sections: [] })
    expect(entries.every((e) => typeof e.changeFrequency === 'string')).toBe(true)
  })
})

describe('STATIC_ROUTES', () => {
  it('contains no dynamic segment', () => {
    expect(STATIC_ROUTES.some((r) => r.path.includes('['))).toBe(false)
  })

  it('contains the legal and informational pages', () => {
    const paths = STATIC_ROUTES.map((r) => r.path)
    expect(paths).toEqual(expect.arrayContaining(['/', '/order', '/deals', '/about', '/contact', '/allergens', '/privacy', '/terms', '/refund-policy', '/cookies']))
  })
})
