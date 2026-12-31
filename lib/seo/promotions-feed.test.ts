import { describe, expect, it } from 'vitest'
import type { DealCard, SectionNode } from '@/lib/deal-storefront'
import type { FeedSource } from './merchant-feed'
import { buildPromotions, buildPromotionsXml } from './promotions-feed'

const item = (id: string, name: string, price: number, over: Partial<FeedSource> = {}): FeedSource => ({
  kind: 'item', id, name, price, description: null, image: '/x.jpg', available: true, category: 'Menu', ...over,
})
const items = [item('burger', 'Ringer Burger', 6.99), item('fries', 'Fries', 2.5), item('spicy', 'Spicy Fries', 2.8), item('cola', 'Cola', 1.1)]

const slot = (label: string, item_ids: string[], min_qty = 1) => ({ label, item_ids, min_qty, max_qty: min_qty })
const deal = (over: Partial<DealCard> = {}, price = 9.49, groups = [slot('Burger', ['burger']), slot('Fries', ['spicy', 'fries']), slot('Drink', ['cola'])]): DealCard => ({
  id: '11111111-2222-3333-4444-555555555555', type: 'bundle', name: 'RINGER MEAL', slug: null, description: null,
  price, image_url: '', sort_order: 0, custom_label: null, config: { price, price_type: 'fixed', groups }, ...over,
})
const build = (d: DealCard, over: { items?: FeedSource[]; now?: Date } = {}) => {
  const menu = over.items ?? items
  const sections = [{ categories: [{ deals: [d] }] }] as unknown as SectionNode[]
  return buildPromotions({
    items: menu, productIds: new Set(menu.map((i) => `item-${i.id}`)), sections, now: over.now ?? new Date('2026-12-23T12:00:00Z'),
  })
}

describe('buildPromotions', () => {
  it('promotes the saving on the cheapest basket, on the main item, naming everything to buy', () => {
    const [p] = build(deal())
    expect(p.saving).toBe(1.1) // 6.99 + 2.50 + 1.10 - 9.49
    expect(p.title).toBe('£1.10 off Ringer Burger + Fries + Cola')
    expect(p.itemIds).toEqual(['item-burger'])
  })

  it('counts packs in the title as single pieces', () => {
    const wings = [item('w', '3x BBQ Wings', 5), item('fries', 'Fries', 2.5)]
    const [p] = build(deal({}, 10, [slot('Wings', ['w'], 2), slot('Fries', ['fries'])]), { items: wings })
    expect(p.title).toBe('£2.50 off 6 BBQ Wings + Fries')
  })

  it('leaves out savings Google calls too small, but keeps £4 or more', () => {
    expect(build(deal({}, 10.2))).toEqual([]) // 39p of £10.59 is under 5%
    expect(build(deal({}, 11))).toEqual([])
    const big = [item('burger', 'Feast', 100), item('fries', 'Fries', 2.5), item('cola', 'Cola', 1.1)]
    expect(build(deal({}, 99.5), { items: big })[0].saving).toBe(4.1)
  })

  it('leaves out a deal whose items cannot be bought from the menu', () => {
    expect(build(deal(), { items: items.filter((i) => i.id !== 'cola') })).toEqual([])
    expect(build(deal(), { items: items.map((i) => (i.id === 'cola' ? { ...i, available: false } : i)) })).toEqual([])
  })

  it('leaves out deals checkout does not discount, and titles over 60 characters', () => {
    expect(build(deal({ type: 'fixed_meal' }))).toEqual([])
    expect(build(deal(), { items: items.map((i) => (i.id === 'burger' ? { ...i, name: 'B'.repeat(50) } : i)) })).toEqual([])
  })

  it('keeps the same id and dates between fetches, within 183 days, and changes both in the next block', () => {
    const at = (now: string) => build(deal(), { now: new Date(now) })[0]
    const a = at('2026-12-23T00:00:00Z')
    expect(at('2027-05-29T23:00:00Z')).toEqual(a)
    expect(a.end.getTime() - a.start.getTime()).toBeLessThanOrEqual(183 * 86_400_000)
    const next = at('2027-05-30T00:00:00Z')
    expect(next.id).not.toBe(a.id)
    expect(next.start.getTime()).toBeGreaterThan(a.end.getTime())
    expect(a.id).toMatch(/^[A-Za-z0-9_]{1,50}$/)
  })

  it("ends with the deal's own end date and gets a new id when the saving changes", () => {
    const until = '2027-01-10T22:00:00.000Z'
    expect(build(deal({ available_until: until }))[0].end.toISOString()).toBe(until)
    expect(build(deal({}, 9))[0].id).not.toBe(build(deal())[0].id)
  })
})

describe('buildPromotionsXml', () => {
  it('writes the attributes Google requires', () => {
    const xml = buildPromotionsXml('https://newchickentime.com', 'New Chicken Time & Co', build(deal()))
    for (const line of [
      '<title>New Chicken Time &amp; Co promotions</title>',
      '<g:promotion_id>deal_11111111222233334444555555555555_110_0</g:promotion_id>',
      '<g:product_applicability>specific_products</g:product_applicability>',
      '<g:offer_type>no_code</g:offer_type>',
      '<g:long_title>£1.10 off Ringer Burger + Fries + Cola</g:long_title>',
      '<g:promotion_effective_dates>2026-12-01T00:00:00+00:00/2027-05-29T23:59:59+00:00</g:promotion_effective_dates>',
      '<g:redemption_channel>online</g:redemption_channel>',
      '<g:promotion_destination>free_listings</g:promotion_destination>',
      '<g:item_id>item-burger</g:item_id>',
    ]) expect(xml).toContain(line)
  })
})
