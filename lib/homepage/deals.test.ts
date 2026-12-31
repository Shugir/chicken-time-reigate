import { describe, expect, it } from 'vitest'
import type { PriceBooster } from '@/lib/pricing/price-booster'
import { dealHiddenReason, dealPrice, pickHomeDeals, validateDealChoice, type DealChoice, type HomeDeal, type HomeDealCategory } from './deals'
import { MAX_CARDS } from './products'

const NOW = new Date('2027-01-15T12:00:00Z')
const deal = (id: string, over: Partial<HomeDeal> = {}): HomeDeal => ({
  id, name: id, description: null, image_url: `https://img.test/${id}`, custom_label: null, category_id: 'buckets',
  is_active: true, available_from: null, available_until: null,
  config: { price: 12.5, groups: [{ label: 'Strips', min_qty: 2, max_qty: 2, item_ids: ['strip'] }, { label: 'Dip', min_qty: 0, max_qty: 1, item_ids: ['dip'] }] },
  ...over,
})
const cat = (id: string, is_active = true): HomeDealCategory => ({ id, name: id, section: 'Sharing', is_active })
const choice = (over: Partial<DealChoice>): DealChoice => ({ deals_mode: 'auto', deal_ids: [], deal_category_ids: [], ...over })
const cats = [cat('buckets'), cat('platters'), cat('hidden', false)]
const menu = [{ id: 'strip', category: 'chicken', is_available: true }, { id: 'dip', category: 'dips', is_available: false }]
const booster: PriceBooster = {
  mode: 'days', enabled: true, adjustment_type: 'percent', amount: 10, include_options: false, include_deals: true,
  days: [5], categories: [], products: [], per_product: false,
}
const pick = (c: Partial<DealChoice>, deals: HomeDeal[], b: PriceBooster | null = null, now = NOW) => pickHomeDeals(choice(c), deals, cats, menu, b, now)
const ids = (cards: { id: string }[]) => cards.map((c) => c.id)

describe('pickHomeDeals', () => {
  it('shows the chosen deals in the chosen order, with the real details and a link to the deal', () => {
    const deals = [deal('a'), deal('b', { description: '2 x Strips\n1 x Dip', image_url: '', custom_label: 'NEW' })]
    expect(pick({ deals_mode: 'deals', deal_ids: ['b', 'deleted', 'a'] }, deals)).toEqual([
      { id: 'b', name: 'b', description: '2 x Strips · 1 x Dip', price: '£12.50', image: null, badge: 'NEW', href: '/order/deal/b' },
      { id: 'a', name: 'a', description: '2 x Strips · 1 x Dip', price: '£12.50', image: 'https://img.test/a', badge: null, href: '/order/deal/a' },
    ])
  })

  it('takes turns between categories, all of them or the chosen ones', () => {
    const deals = [deal('a1'), deal('a2'), deal('p1', { category_id: 'platters' }), deal('h1', { category_id: 'hidden' })]
    expect(ids(pick({}, deals))).toEqual(['a1', 'p1', 'a2'])
    expect(ids(pick({ deals_mode: 'categories', deal_category_ids: ['platters', 'hidden'] }, deals))).toEqual(['p1'])
  })

  it('shows nothing when switched off, and nothing in place of chosen deals that are over', () => {
    expect(pick({ deals_mode: 'off', deal_ids: ['a'] }, [deal('a')])).toEqual([])
    expect(pick({ deals_mode: 'deals', deal_ids: ['a'] }, [deal('a', { is_active: false }), deal('b')])).toEqual([])
  })

  it('shows and hides a timed deal by the clock, not by when it was loaded', () => {
    const deals = [deal('t', { available_from: '2027-01-15T11:00:00Z', available_until: '2027-01-15T13:00:00Z' })]
    expect(['10:59', '11:00', '13:00', '13:01'].map((t) => pick({}, deals, null, new Date(`2027-01-15T${t}:00Z`)).length)).toEqual([0, 1, 1, 0])
  })

  it('stops at the most cards the row holds', () => {
    expect(pick({}, Array.from({ length: MAX_CARDS + 3 }, (_, i) => deal(`d${i}`)))).toHaveLength(MAX_CARDS)
  })
})

describe('dealPrice', () => {
  it('is what the deal page and checkout use: raised on booster days only, and words for a percent deal', () => {
    expect(dealPrice(deal('a'), booster, NOW)).toBe('£13.75') // a Friday
    expect(dealPrice(deal('a'), booster, new Date('2027-01-16T12:00:00Z'))).toBe('£12.50')
    expect(dealPrice(deal('a', { config: { price: 0, price_type: 'percent', discount_percent: 20, groups: [] } }), booster, NOW)).toBe('20% off')
  })
})

describe('dealHiddenReason', () => {
  const why = (d?: HomeDeal, items = menu) => dealHiddenReason(d, cats, items, NOW)
  it('says why customers cannot order a deal', () => {
    expect(why(deal('a'))).toBeNull()
    expect(why()).toBe('Deleted')
    expect(why(deal('a', { is_active: false }))).toBe('Switched off')
    expect(why(deal('a', { available_from: '2027-02-01T00:00:00Z' }))).toBe('Not started yet')
    expect(why(deal('a', { available_until: '2027-01-01T00:00:00Z' }))).toBe('Ended')
    expect(why(deal('a', { category_id: 'hidden' }))).toBe('Not shown on the Deals page')
    expect(why(deal('a', { category_id: null }))).toBe('Not shown on the Deals page')
    expect(why(deal('a'), [{ ...menu[0], is_available: false }])).toBe('Its items are sold out')
  })
  it('counts any item in a slot\'s category', () => {
    const d = deal('a', { config: { price: 5, groups: [{ label: 'Any', min_qty: 1, max_qty: 1, category: 'Chicken' }] } })
    expect(why(d)).toBeNull()
    expect(why(d, [menu[1]])).toBe('Its items are sold out')
  })
})

describe('validateDealChoice', () => {
  const id = (n: number) => `3f2504e0-4f89-41d3-9a0c-${String(n).padStart(12, '0')}`
  const check = (over: object) => validateDealChoice({ deals_mode: 'deals', deal_ids: [id(1)], deal_category_ids: [], ...over })
  it('keeps a good choice, once each, and drops anything else sent', () => {
    expect(check({ deal_ids: [id(2), id(1), id(2)], hero_image: 'x' })).toEqual({ ok: true, value: { deals_mode: 'deals', deal_ids: [id(2), id(1)], deal_category_ids: [] } })
    expect(check({ deals_mode: 'off', deal_ids: [] }).ok).toBe(true)
  })
  it.each([
    [{ deals_mode: 'all' }], [{ deal_ids: [] }], [{ deal_ids: 'x' }], [{ deal_ids: ['x'] }], [{ deal_ids: [null] }],
    [{ deals_mode: 'categories' }], [{ deal_category_ids: undefined }], [{ deal_ids: Array.from({ length: MAX_CARDS + 1 }, (_, i) => id(i)) }],
  ])('refuses %j', (over) => expect(check(over).ok).toBe(false))
})
