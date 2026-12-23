/**
 * Live technical visibility audit.
 *
 * Grades what the site actually emits (robots rules, sitemap entries, the
 * llms.txt text, the data behind the JSON-LD) against plain checks. No score is
 * invented: each item is Pass, Warning or Action Needed with the reason and a
 * link to the screen that fixes it.
 */
import type { MetadataRoute } from 'next'
import { AI_SEARCH_BOTS, PRIVATE_DISALLOW } from '@/lib/seo/robots'
import { CANONICAL_SITE_URL } from '@/lib/seo/site-config'
import { toOpeningHours } from '@/lib/seo/jsonld'
import { splitList, type MarketingSettings } from '@/lib/marketing-settings'
import { toPublicMarketing } from '@/lib/marketing/public'
import type { BusinessHours } from '@/lib/store-status'
import type { FeedSkip } from '@/lib/seo/merchant-feed'

export type AuditStatus = 'pass' | 'warning' | 'action'
export type AuditGroup = 'seo' | 'aeo' | 'geo' | 'social'

export interface AuditCheck {
  id:      string
  group:   AuditGroup
  label:   string
  status:  AuditStatus
  detail:  string
  fixHref: string | null
  fixLabel?: string
}

export interface AuditInput {
  siteUrl:        string
  maintenanceMode: boolean
  settings:       MarketingSettings
  /** Business identity after the marketing → store_settings fallback. */
  address:        string | null
  phone:          string | null
  hours:          BusinessHours | null
  robots:         MetadataRoute.Robots
  sitemapUrls:    string[]
  /** The generated llms.txt body, or null when it is switched off. */
  llmsTxt:        string | null
  menuItemCount:  number
  publishedFaqCount: number
  /** Google Merchant Center feed contents; the check is left out when absent. */
  merchantFeed?:  MerchantFeedStatus
}

export interface MerchantFeedStatus {
  url:      string
  products: number
  /** Deals listed as products because they cannot be a Google promotion. */
  deals:    number
  /** Deals in the separate promotions feed. */
  promotions: number
  skipped:  FeedSkip[]
  missingDescription: string[]
}

export interface AuditResult {
  checks:  AuditCheck[]
  passed:  number
  total:   number
  groups:  Record<AuditGroup, { passed: number; total: number }>
  generatedAt: string
  merchantFeed?: MerchantFeedStatus
}

export const GROUP_LABELS: Record<AuditGroup, string> = {
  seo: 'SEO',
  aeo: 'AEO',
  geo: 'GEO / AI',
  social: 'Social & Tracking',
}

const SEO_PAGE = '/admin/marketing/seo'
const SOCIAL_PAGE = '/admin/marketing'
const STORE_SETTINGS = '/admin/settings'
/** The Menu Manager is the admin index; there is no /admin/menu list page. */
const MENU_PAGE = '/admin'
const DEALS_PAGE = '/admin/deals'

/** "A, B, C, D, E and 4 more": enough names to act on without flooding the card. */
export function nameList(names: string[], max = 5): string {
  if (names.length <= max) return names.join(', ')
  return `${names.slice(0, max).join(', ')} and ${names.length - max} more`
}

/** A feed item's name, marked when it is a deal (deals and menu items can share a name). */
export const feedItemName = (x: FeedSkip) => (x.kind === 'deal' ? `${x.name} (deal)` : x.name)

type RobotsRule = { userAgent?: string | string[]; allow?: string | string[]; disallow?: string | string[] }
const asList = (v: string | string[] | undefined) => (v == null ? [] : Array.isArray(v) ? v : [v])

function rulesFor(robots: MetadataRoute.Robots, agent: string): RobotsRule | undefined {
  const rules = (Array.isArray(robots.rules) ? robots.rules : [robots.rules]) as RobotsRule[]
  return rules.find((r) => asList(r.userAgent).includes(agent)) ?? rules.find((r) => asList(r.userAgent).includes('*'))
}

const blocksAll = (rule: RobotsRule | undefined) => asList(rule?.disallow).includes('/')

export function runVisibilityAudit(input: AuditInput, now: Date = new Date()): AuditResult {
  const s = input.settings
  const checks: AuditCheck[] = []
  const add = (c: AuditCheck) => checks.push(c)

  // ── SEO ────────────────────────────────────────────────────────────────────
  add(input.maintenanceMode
    ? { id: 'site-live', group: 'seo', label: 'Site live and indexable', status: 'action',
        detail: 'Maintenance Mode is ON, so customers and search engines see the maintenance screen instead of the menu.',
        fixHref: STORE_SETTINGS, fixLabel: 'Turn off in Store Settings' }
    : { id: 'site-live', group: 'seo', label: 'Site live and indexable', status: 'pass',
        detail: 'Maintenance Mode is off.', fixHref: null })

  const canonical = input.siteUrl === CANONICAL_SITE_URL
  add({ id: 'canonical', group: 'seo', label: 'Canonical domain', status: canonical ? 'pass' : 'action',
    detail: canonical
      ? `Canonical links, robots.txt and the sitemap use ${CANONICAL_SITE_URL}.`
      : `Pages announce ${input.siteUrl} as their address instead of ${CANONICAL_SITE_URL}. Set NEXT_PUBLIC_SITE_URL in the hosting environment.`,
    fixHref: null })

  const copy = [s.seo_home_title, s.seo_home_description, s.seo_deals_title, s.seo_deals_description, s.seo_menu_title, s.seo_menu_description]
  const filled = copy.filter((v) => v?.trim()).length
  add({ id: 'meta-tags', group: 'seo', label: 'Page titles and descriptions',
    status: filled === copy.length ? 'pass' : 'warning',
    detail: filled === copy.length
      ? 'Home, Deals and Menu all have custom titles and descriptions.'
      : `${filled} of ${copy.length} fields set. Pages without one use a built-in default, which works but is generic.`,
    fixHref: `${SEO_PAGE}#meta`, fixLabel: 'Edit meta tags' })

  const needed = ['/', '/order', '/deals', '/contact'].map((p) => (p === '/' ? input.siteUrl : `${input.siteUrl}${p}`))
  const missing = needed.filter((u) => !input.sitemapUrls.includes(u))
  add({ id: 'sitemap', group: 'seo', label: 'XML sitemap', status: missing.length === 0 ? 'pass' : 'action',
    detail: missing.length === 0
      ? `${input.sitemapUrls.length} public URLs listed, including Home, Order, Deals and Contact.`
      : `Missing from the sitemap: ${missing.join(', ')}.`,
    fixHref: null })

  const star = rulesFor(input.robots, '*')
  const privateMissing = PRIVATE_DISALLOW.filter((p) => !asList(star?.disallow).includes(p))
  add({ id: 'robots-private', group: 'seo', label: 'Private routes hidden from crawlers',
    status: privateMissing.length === 0 ? 'pass' : 'action',
    detail: privateMissing.length === 0
      ? 'robots.txt blocks admin, kitchen, dispatch, driver, account and API routes.'
      : `robots.txt does not block: ${privateMissing.join(', ')}.`,
    fixHref: null })

  const feed = input.merchantFeed
  if (feed) {
    const included = feed.products + feed.deals
    const gaps = feed.skipped.length + feed.missingDescription.length
    const noPhoto = feed.skipped.filter((x) => x.reason === 'image').map(feedItemName)
    const noPrice = feed.skipped.filter((x) => x.reason === 'price').map(feedItemName)
    const onlyDeals = feed.missingDescription.length === 0 && feed.skipped.length > 0 && feed.skipped.every((x) => x.kind === 'deal')
    add({ id: 'merchant-feed', group: 'seo', label: 'Google Merchant Center feed',
      status: included === 0 ? 'action' : gaps === 0 ? 'pass' : 'warning',
      detail: (included === 0
        ? 'The product feed is live but empty: no published item has both a price and a photo.'
        : `${feed.products} menu items and ${feed.deals} deals in the product feed, ${feed.promotions} deals in the promotions feed.`)
        + (noPhoto.length ? ` Left out, no photo (${noPhoto.length}): ${nameList(noPhoto)}.` : '')
        + (noPrice.length ? ` Left out, no fixed price (${noPrice.length}): ${nameList(noPrice)}.` : '')
        + (feed.missingDescription.length
          ? ` No description (${feed.missingDescription.length}): ${nameList(feed.missingDescription)}.`
          : ''),
      fixHref: onlyDeals ? DEALS_PAGE : MENU_PAGE, fixLabel: onlyDeals ? 'Open Deals' : 'Open Menu Manager' })
  }

  // ── AEO ────────────────────────────────────────────────────────────────────
  const faqs = input.publishedFaqCount
  add({ id: 'faq', group: 'aeo', label: 'Published FAQs (FAQPage)', status: faqs >= 3 ? 'pass' : faqs > 0 ? 'warning' : 'action',
    detail: faqs >= 3
      ? `${faqs} published FAQs appear on the Contact page and as FAQPage structured data.`
      : faqs > 0
        ? `${faqs} published FAQ${faqs === 1 ? '' : 's'}. Aim for at least 3 so answer engines have more to quote.`
        : 'No published FAQs, so the FAQ section and FAQPage structured data are not shown.',
    fixHref: `${SEO_PAGE}#faqs`, fixLabel: 'Manage FAQs' })

  const hoursSpec = toOpeningHours(input.hours)
  const napMissing = [!input.address?.trim() && 'address', !input.phone?.trim() && 'phone', !hoursSpec && 'opening hours'].filter(Boolean)
  add({ id: 'schema-nap', group: 'aeo', label: 'Restaurant structured data', status: napMissing.length === 0 ? 'pass' : 'action',
    detail: napMissing.length === 0
      ? `FastFoodRestaurant includes address, phone and ${hoursSpec!.length} days of opening hours.`
      : `FastFoodRestaurant is missing: ${napMissing.join(', ')}.`,
    fixHref: STORE_SETTINGS, fixLabel: 'Edit in Store Settings' })

  add({ id: 'schema-menu', group: 'aeo', label: 'Menu structured data', status: input.menuItemCount > 0 ? 'pass' : 'action',
    detail: input.menuItemCount > 0
      ? `The /order page publishes ${input.menuItemCount} available menu items as Menu / MenuItem data.`
      : 'No available menu items, so the Menu structured data is empty.',
    fixHref: MENU_PAGE, fixLabel: 'Open Menu Manager' })

  // ── GEO / AI ───────────────────────────────────────────────────────────────
  const blockedSearch = AI_SEARCH_BOTS.filter((bot) => blocksAll(rulesFor(input.robots, bot)))
  add({ id: 'ai-search', group: 'geo', label: 'AI search crawlers allowed', status: blockedSearch.length === 0 ? 'pass' : 'action',
    detail: blockedSearch.length === 0
      ? `${AI_SEARCH_BOTS.join(', ')} may crawl the public pages.`
      : `Blocked in robots.txt: ${blockedSearch.join(', ')}. AI assistants and search cannot read or cite the site.`,
    fixHref: `${SEO_PAGE}#crawlers`, fixLabel: 'Crawler settings' })

  const llms = input.llmsTxt
  const llmsGaps = llms == null ? [] : [
    !s.business_summary?.trim() && 'business summary',
    !llms.includes('## Opening hours') && 'opening hours',
    !llms.includes('## Menu') && 'menu',
  ].filter(Boolean)
  add({ id: 'llms', group: 'geo', label: 'llms.txt AI guide',
    status: llms == null ? 'action' : llmsGaps.length === 0 ? 'pass' : 'warning',
    detail: llms == null
      ? '/llms.txt is switched off and returns 404.'
      : llmsGaps.length === 0
        ? '/llms.txt is live with the business summary, opening hours and menu.'
        : `/llms.txt is live but has no ${llmsGaps.join(', ')}.`,
    fixHref: `${SEO_PAGE}#crawlers`, fixLabel: 'llms.txt settings' })

  const profileGaps = [
    !s.business_summary?.trim() && 'business summary',
    s.serves_cuisine.length === 0 && 'cuisine tags',
    splitList(s.service_areas).length === 0 && 'service areas',
    !s.price_range?.trim() && 'price range',
  ].filter(Boolean)
  add({ id: 'geo-profile', group: 'geo', label: 'Local business profile', status: profileGaps.length === 0 ? 'pass' : 'warning',
    detail: profileGaps.length === 0
      ? 'Summary, cuisines, service areas and price range feed structured data and llms.txt.'
      : `Not set yet: ${profileGaps.join(', ')}.`,
    fixHref: `${SEO_PAGE}#profile`, fixLabel: 'Edit profile' })

  // ── Social & Tracking ──────────────────────────────────────────────────────
  const pub = toPublicMarketing(s)
  const ogComplete = !!(s.og_title?.trim() && s.og_description?.trim())
  add({ id: 'open-graph', group: 'social', label: 'Open Graph share preview',
    status: ogComplete && s.default_og_image_url ? 'pass' : 'warning',
    detail: ogComplete && s.default_og_image_url
      ? 'Share title, description and image are set.'
      : `Missing: ${[!s.og_title?.trim() && 'share title', !s.og_description?.trim() && 'share description', !s.default_og_image_url && 'share image'].filter(Boolean).join(', ')}. Defaults are used.`,
    fixHref: `${SOCIAL_PAGE}#share`, fixLabel: 'Edit share preview' })

  add({ id: 'socials', group: 'social', label: 'Social profiles (sameAs)', status: pub.socials.length > 0 ? 'pass' : 'warning',
    detail: pub.socials.length > 0
      ? `${pub.socials.length} profile${pub.socials.length === 1 ? '' : 's'} linked in the footer and as sameAs in structured data.`
      : 'No social profiles linked, so search engines cannot connect the site to them.',
    fixHref: `${SOCIAL_PAGE}#social`, fixLabel: 'Add profiles' })

  add({ id: 'whatsapp', group: 'social', label: 'WhatsApp chat', status: pub.whatsapp ? 'pass' : 'warning',
    detail: pub.whatsapp ? 'WhatsApp click-to-chat is on.' : 'WhatsApp click-to-chat is off or has no valid number.',
    fixHref: `${SOCIAL_PAGE}#whatsapp`, fixLabel: 'Set up WhatsApp' })

  const pixels = Object.entries({ GA4: pub.tracking.ga4, GTM: pub.tracking.gtm, Meta: pub.tracking.metaPixel, TikTok: pub.tracking.tiktokPixel })
    .filter(([, v]) => v).map(([k]) => k)
  add({ id: 'pixels', group: 'social', label: 'Analytics and pixels', status: pixels.length > 0 ? 'pass' : 'warning',
    detail: pixels.length > 0
      ? `Configured: ${pixels.join(', ')}. They load only after cookie consent.`
      : 'No analytics or ad pixel is configured, so visits and orders are not measured.',
    fixHref: `${SOCIAL_PAGE}#pixels`, fixLabel: 'Add tracking IDs' })

  const groups = { seo: { passed: 0, total: 0 }, aeo: { passed: 0, total: 0 }, geo: { passed: 0, total: 0 }, social: { passed: 0, total: 0 } }
  for (const c of checks) {
    groups[c.group].total += 1
    if (c.status === 'pass') groups[c.group].passed += 1
  }

  return {
    merchantFeed: input.merchantFeed,
    checks,
    passed: checks.filter((c) => c.status === 'pass').length,
    total: checks.length,
    groups,
    generatedAt: now.toISOString(),
  }
}
