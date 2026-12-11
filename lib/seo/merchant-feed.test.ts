import { describe, expect, it } from 'vitest'
import {
  buildFeedSummary, buildMerchantFeedXml, dealFeedSources, escapeXml, feedImage, menuFeedSources,
  plainText, type FeedInput, type FeedSource, type MenuFeedRow,
} from './merchant-feed'
import type { PriceBooster } from '@/lib/pricing/price-booster'
import type { SectionNode } from '@/lib/deal-storefront'

const SITE = 'https://newchickentime.com'

const src = (over: Partial<FeedSource> = {}): FeedSource => ({
  kind: 'item', id: 'a1', name: 'Zinger Burger', description: 'Spicy fillet', price: 5.99,
  image: '/images/zinger.jpg', available: true, category: 'Burgers', ...over,
})

const input = (sources: FeedSource[], over: Partial<FeedInput> = {}): FeedInput => ({
  siteUrl: SITE, brand: 'Chicken Time Reigate', summary: 'Fried chicken in Reigate.', sources, ...over,
})

describe('buildMerchantFeedXml', () => {
  const xml = buildMerchantFeedXml(input([src(), src({ kind: 'deal', id: 'd9', name: 'Family Bucket', price: 19.99, category: 'Buckets' })]))

  it('is RSS 2.0 with the Google namespace', () => {
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">')).toBe(true)
    expect(xml.trimEnd().endsWith('</channel>\n</rss>')).toBe(true)
    expect(xml.match(/<item>/g)).toHaveLength(2)
  })

  it('carries every required attribute for a menu item', () => {
    for (const line of [
      '<g:id>item-a1</g:id>',
      '<g:title>Zinger Burger</g:title>',
      '<g:description>Spicy fillet</g:description>',
      `<g:link>${SITE}/order</g:link>`,
      `<g:image_link>${SITE}/images/zinger.jpg</g:image_link>`,
      '<g:availability>in_stock</g:availability>',
      '<g:price>5.99 GBP</g:price>',
      '<g:condition>new</g:condition>',
      '<g:brand>Chicken Time Reigate</g:brand>',
      '<g:google_product_category>5814</g:google_product_category>',
      '<g:product_type>Takeaway &gt; Burgers</g:product_type>',
      '<g:identifier_exists>no</g:identifier_exists>',
    ]) expect(xml).toContain(line)
  })

  it('links deals to /deals with a deal id', () => {
    expect(xml).toContain('<g:id>deal-d9</g:id>')
    expect(xml).toContain(`<g:link>${SITE}/deals</g:link>`)
    expect(xml).toContain('<g:product_type>Deals &gt; Buckets</g:product_type>')
  })

  it("escapes & < > \" ' and strips tags and control characters", () => {
    const out = buildMerchantFeedXml(input([src({
      name: `Tom & Jerry's "Big" <Box>`,
      description: '<b>Hot</b> & crispy\u0007 <script>x</script>',
    })]))
    expect(out).toContain('<g:title>Tom &amp; Jerry&apos;s &quot;Big&quot;</g:title>')
    expect(out).toContain('<g:description>Hot &amp; crispy x</g:description>')
    expect(out).not.toContain('\u0007')
    expect(escapeXml(`&<>"'`)).toBe('&amp;&lt;&gt;&quot;&apos;')
  })

  it('names nothing that is not in the input (no placeholders)', () => {
    const out = buildMerchantFeedXml(input([src()], { brand: 'Brand X', summary: null, siteUrl: 'https://example.test' }))
    expect(out).not.toMatch(/newchickentime|Chicken Time|Reigate|lorem|example\.com|placeholder/i)
    expect(out).toContain('<g:brand>Brand X</g:brand>')
  })
})

describe('buildFeedSummary', () => {
  it('skips items with no image or a £0 / missing price, and says why', () => {
    const s = buildFeedSummary(input([
      src({ id: '1', name: 'No Image', image: null }),
      src({ id: '2', name: 'Free Dip', price: 0 }),
      src({ id: '3', name: 'Percent Deal', kind: 'deal', price: null }),
      src({ id: '4', name: 'Insecure', image: 'http://cdn.test/x.jpg' }),
      src({ id: '5', name: 'Stock Photo', image: 'https://stock.test/p.jpg' }),
      src({ id: '6', name: 'Good' }),
    ], { placeholderImages: ['https://stock.test/p.jpg'] }))
    expect(s.products.map((p) => p.title)).toEqual(['Good'])
    expect(s.skipped).toEqual([
      { kind: 'item', name: 'No Image', reason: 'image' },
      { kind: 'item', name: 'Free Dip', reason: 'price' },
      { kind: 'deal', name: 'Percent Deal', reason: 'price' },
      { kind: 'item', name: 'Insecure', reason: 'image' },
      { kind: 'item', name: 'Stock Photo', reason: 'image' },
    ])
  })

  it('falls back to the category and store summary for a blank description', () => {
    const s = buildFeedSummary(input([src({ description: '  ' })]))
    expect(s.products[0].description).toBe('Burgers from Chicken Time Reigate. Fried chicken in Reigate.')
    expect(s.missingDescription).toEqual(['Zinger Burger'])
  })

  it('marks unavailable items out_of_stock and clips long titles and ids', () => {
    const s = buildFeedSummary(input([src({ available: false, name: 'x'.repeat(200), id: 'y'.repeat(60) })]))
    expect(s.products[0].availability).toBe('out_of_stock')
    expect(s.products[0].title.length).toBe(150)
    expect(s.products[0].id.length).toBe(50)
  })
})

describe('feed helpers', () => {
  it('resolves site-relative images and keeps absolute https ones', () => {
    expect(feedImage('/a.jpg', SITE)).toBe(`${SITE}/a.jpg`)
    expect(feedImage('https://cdn.test/a.jpg', SITE)).toBe('https://cdn.test/a.jpg')
    expect(feedImage('//cdn.test/a.jpg', SITE)).toBeNull()
    expect(feedImage('', SITE)).toBeNull()
  })

  it('plainText collapses whitespace', () => {
    expect(plainText(' a\n\n<br/>b ')).toBe('a b')
  })
})

describe('menuFeedSources', () => {
  const rows: MenuFeedRow[] = [
    { id: 'b1', name: 'Burger', description: null, price: '5.99', image_url: '/b.jpg', category: 'burgers', is_available: true },
    { id: 'h1', name: 'Hidden', description: null, price: 3, image_url: '/h.jpg', category: 'retired', is_available: true },
  ]
  const categories = [{ slug: 'burgers', name: 'Burgers' }]
  const booster: PriceBooster = {
    mode: 'all', enabled: true, adjustment_type: 'percent', amount: 10,
    include_options: false, include_deals: false, days: [], categories: [], products: [], per_product: false,
  }
  const now = new Date('2025-12-10T12:00:00Z')

  it('keeps only items in active categories, named by category', () => {
    const out = menuFeedSources(rows, categories, null, now)
    expect(out.map((s) => s.id)).toEqual(['b1'])
    expect(out[0]).toMatchObject({ category: 'Burgers', price: 5.99 })
  })

  it('prices with the active Price Booster, exactly as the storefront does', () => {
    const [item] = menuFeedSources(rows, categories, booster, now)
    expect(item.price).toBe(6.59)
    const xml = buildMerchantFeedXml(input([item]))
    expect(xml).toContain('<g:price>6.59 GBP</g:price>')
  })
})

describe('dealFeedSources', () => {
  it('maps live deals with their category, and spells out a blank description from the bundle', () => {
    const sections = [{
      id: 's', name: 'Meals', slug: 'meals', image_url: '/s.jpg', sort_order: 0,
      categories: [{
        id: 'c', name: 'Buckets', slug: 'buckets', image_url: '/c.jpg', sort_order: 0,
        deals: [{ id: 'd1', name: 'Bucket', slug: null, description: '8 x Wings\n1 x Fries', price: 12.5, image_url: '/d.jpg', sort_order: 0, custom_label: null }],
      }],
    }] as unknown as SectionNode[]
    expect(dealFeedSources(sections)).toEqual([{
      kind: 'deal', id: 'd1', name: 'Bucket', description: '8 x Wings\n1 x Fries', price: 12.5,
      image: '/d.jpg', available: true, category: 'Buckets',
    }])
  })
})
