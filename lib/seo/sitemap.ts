/**
 * Sitemap entries built from live catalogue data.
 *
 * Static routes are always present. Deal routes come from the live deal tree,
 * so a deal that goes inactive, or a category that is switched off, disappears
 * from the sitemap with no manual step.
 */

import { absoluteUrl } from './site-config'

export interface StaticRoute {
  path:            string
  changeFrequency: 'always' | 'hourly' | 'daily' | 'weekly' | 'monthly' | 'yearly' | 'never'
  priority:        number
}

/** Public, indexable pages. Nothing from /admin, /api, /kitchen, /account or /checkout. */
export const STATIC_ROUTES: StaticRoute[] = [
  { path: '/',         changeFrequency: 'daily',   priority: 1 },
  { path: '/order',    changeFrequency: 'daily',   priority: 0.9 },
  { path: '/deals',    changeFrequency: 'daily',   priority: 0.9 },
  { path: '/about',    changeFrequency: 'monthly', priority: 0.5 },
  { path: '/contact',  changeFrequency: 'monthly', priority: 0.6 },
  { path: '/allergens', changeFrequency: 'monthly', priority: 0.5 },
  { path: '/privacy',  changeFrequency: 'yearly',  priority: 0.3 },
  { path: '/terms',    changeFrequency: 'yearly',  priority: 0.3 },
  { path: '/refund-policy', changeFrequency: 'yearly', priority: 0.3 },
  { path: '/cookies',  changeFrequency: 'yearly',  priority: 0.3 },
]

export interface SitemapEntry {
  url:             string
  lastModified:    Date
  changeFrequency: StaticRoute['changeFrequency']
  priority:        number
}

interface RawDeal {
  id:           string
  is_active?:   boolean
  category_id?: string | null
}

interface RawCategory {
  id:         string
  is_active?: boolean
  deals?:     RawDeal[]
}

interface RawSection {
  id:          string
  is_active?:  boolean
  categories?: RawCategory[]
}

export interface SitemapInput {
  siteUrl:  string
  sections: RawSection[]
  /** Optional flat deal list; strays are added without re-checking tree parents. */
  deals?:   RawDeal[]
  now:      Date
}

export function buildSitemapEntries(input: SitemapInput): SitemapEntry[] {
  const entries: SitemapEntry[] = STATIC_ROUTES.map((route) => ({
    url: route.path === '/' ? input.siteUrl : `${input.siteUrl}${route.path}`,
    lastModified: input.now,
    changeFrequency: route.changeFrequency,
    priority: route.priority,
  }))

  const seen = new Set<string>()

  const add = (deal: RawDeal) => {
    if (deal.is_active === false) return
    if (seen.has(deal.id)) return
    seen.add(deal.id)
    entries.push({
      url: absoluteUrl(`/order/deal/${deal.id}`, input.siteUrl),
      lastModified: input.now,
      changeFrequency: 'weekly',
      priority: 0.7,
    })
  }

  for (const section of input.sections) {
    if (section.is_active === false) continue
    for (const category of section.categories ?? []) {
      if (category.is_active === false) continue
      for (const deal of category.deals ?? []) add(deal)
    }
  }

  // Deals that carry a category but whose section or category was not in the
  // tree (an omitted query, or a flat list) are still public pages. The tree
  // walk owns the section/category flags, so anything it saw is skipped here:
  // an inactive parent must not be resurrected by the flat list.
  const claimed = new Set<string>()
  for (const section of input.sections) {
    for (const category of section.categories ?? []) {
      for (const deal of category.deals ?? []) claimed.add(deal.id)
    }
  }
  for (const deal of input.deals ?? []) {
    if (claimed.has(deal.id)) continue
    add(deal)
  }

  return entries
}
