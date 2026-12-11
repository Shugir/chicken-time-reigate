/**
 * Google Merchant Center product feed (RSS 2.0 + the g: namespace), built from
 * live menu items and deals at storefront prices. Pure: the server loader
 * gathers the rows, this decides what goes in and renders the XML.
 */
import { boostMenuRow, type PriceBooster } from '@/lib/pricing/price-booster'
import { dealLines, type SectionNode } from '@/lib/deal-storefront'

/** Food, Beverages & Tobacco > Food Items > Prepared Food */
export const PREPARED_FOOD_CATEGORY = '5814'

export interface FeedSource {
  kind:        'item' | 'deal'
  id:          string
  name:        string
  description: string | null
  /** Storefront price, VAT included, after the Price Booster. */
  price:       number | null
  image:       string | null
  available:   boolean
  /** Display name of the menu or deal category. */
  category:    string | null
}

export interface FeedInput {
  siteUrl: string
  brand:   string
  summary: string | null
  sources: FeedSource[]
  /** Image URLs that are stock placeholders rather than a photo of the product. */
  placeholderImages?: string[]
}

export interface FeedProduct {
  id:          string
  title:       string
  description: string
  link:        string
  imageLink:   string
  availability: 'in_stock' | 'out_of_stock'
  price:       string
  productType: string
}

export interface FeedSkip {
  kind:   FeedSource['kind']
  name:   string
  reason: 'image' | 'price'
}

export interface FeedSummary {
  products: FeedProduct[]
  skipped:  FeedSkip[]
  /** Included, but described with the category fallback. */
  missingDescription: string[]
}

export interface MenuFeedRow {
  id:           string
  name:         string
  description:  string | null
  price:        number | string
  image_url:    string | null
  category:     string | null
  is_available: boolean
}

/**
 * Menu rows in an active category, at the storefront price: the same
 * boostMenuRow the menu and checkout use, so the feed never disagrees with the site.
 */
export function menuFeedSources(
  rows: MenuFeedRow[],
  categories: Array<{ slug: string; name: string }>,
  booster: PriceBooster | null | undefined,
  now: Date,
): FeedSource[] {
  const names = new Map(categories.map((c) => [c.slug, c.name]))
  return rows
    .filter((r) => r.category != null && names.has(r.category))
    .map((r) => boostMenuRow(r, booster, now))
    .map((r) => ({
      kind: 'item' as const,
      id: r.id,
      name: r.name,
      description: r.description,
      price: Number(r.price),
      image: r.image_url,
      available: r.is_available,
      category: names.get(r.category!) ?? null,
    }))
}

/** Live deals from getDealTree, which has already applied the Price Booster. */
export function dealFeedSources(sections: SectionNode[]): FeedSource[] {
  return sections.flatMap((section) => section.categories.flatMap((category) => category.deals.map((d) => ({
    kind: 'deal' as const,
    id: d.id,
    name: d.name,
    description: d.description?.trim() ? d.description : dealLines(d).join(', ') || null,
    price: d.price,
    image: d.image_url,
    available: true,
    category: category.name,
  }))))
}

const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g

/** Plain text: tags and control characters removed, whitespace collapsed. */
export function plainText(value: string | null | undefined): string {
  return (value ?? '').replace(/<[^>]*>/g, ' ').replace(CONTROL, '').replace(/\s+/g, ' ').trim()
}

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

const clip = (s: string, max: number) => (s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`)

export const feedPrice = (price: number) => `${price.toFixed(2)} GBP`

/** Absolute https image, with site-relative paths resolved against the site. Null when unusable. */
export function feedImage(image: string | null, siteUrl: string): string | null {
  const raw = image?.trim()
  if (!raw) return null
  const url = raw.startsWith('/') && !raw.startsWith('//') ? `${siteUrl.replace(/\/+$/, '')}${raw}` : raw
  return url.startsWith('https://') ? url : null
}

export function buildFeedSummary(input: FeedInput): FeedSummary {
  const site = input.siteUrl.replace(/\/+$/, '')
  const placeholders = new Set(input.placeholderImages ?? [])
  const products: FeedProduct[] = []
  const skipped: FeedSkip[] = []
  const missingDescription: string[] = []

  for (const s of input.sources) {
    const name = plainText(s.name)
    if (!name) continue
    if (s.price == null || !Number.isFinite(s.price) || s.price <= 0) {
      skipped.push({ kind: s.kind, name, reason: 'price' })
      continue
    }
    const imageLink = s.image && placeholders.has(s.image) ? null : feedImage(s.image, site)
    if (!imageLink) {
      skipped.push({ kind: s.kind, name, reason: 'image' })
      continue
    }

    const category = plainText(s.category)
    let description = plainText(s.description)
    if (!description) {
      missingDescription.push(name)
      description = [
        category ? `${category} from ${input.brand}.` : `${name} from ${input.brand}.`,
        plainText(input.summary),
      ].filter(Boolean).join(' ')
    }

    products.push({
      id: clip(`${s.kind}-${s.id}`, 50),
      title: clip(name, 150),
      description: clip(description, 5000),
      link: `${site}${s.kind === 'deal' ? '/deals' : '/order'}`,
      imageLink,
      availability: s.available ? 'in_stock' : 'out_of_stock',
      price: feedPrice(s.price),
      productType: [s.kind === 'deal' ? 'Deals' : 'Takeaway', category].filter(Boolean).join(' > '),
    })
  }

  return { products, skipped, missingDescription }
}

export function buildMerchantFeedXml(input: FeedInput, summary: FeedSummary = buildFeedSummary(input)): string {
  const site = input.siteUrl.replace(/\/+$/, '')
  const tag = (name: string, value: string) => `      <g:${name}>${escapeXml(value)}</g:${name}>`
  const items = summary.products.map((p) => [
    '    <item>',
    tag('id', p.id),
    tag('title', p.title),
    tag('description', p.description),
    tag('link', p.link),
    tag('image_link', p.imageLink),
    tag('availability', p.availability),
    tag('price', p.price),
    tag('condition', 'new'),
    tag('brand', input.brand),
    tag('google_product_category', PREPARED_FOOD_CATEGORY),
    tag('product_type', p.productType),
    tag('identifier_exists', 'no'),
    '    </item>',
  ].join('\n'))

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">',
    '  <channel>',
    `    <title>${escapeXml(input.brand)}</title>`,
    `    <link>${escapeXml(site)}</link>`,
    `    <description>${escapeXml(plainText(input.summary) || `Menu and deals from ${input.brand}`)}</description>`,
    ...items,
    '  </channel>',
    '</rss>',
    '',
  ].join('\n')
}
