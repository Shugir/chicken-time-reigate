import { describe, it, expect } from 'vitest'
import {
  normalizeTree, formatPrice, descriptionLines, filterTree, countDeals, dealLines,
} from './deal-storefront'

const deal = (over: Record<string, unknown> = {}) => ({
  id: 'd1', name: 'SINGLE PLATTER', slug: 'single-platter', description: null,
  price: 20.99, image_url: '/d.jpg', sort_order: 1, custom_label: null, ...over,
})

const category = (over: Record<string, unknown> = {}) => ({
  id: 'c1', name: 'SINGLE PLATTER', slug: 'single-platter', image_url: '/c.jpg', sort_order: 1,
  deals: [deal()], ...over,
})

const section = (over: Record<string, unknown> = {}) => ({
  id: 's1', name: 'Peri-Peri Chicken', slug: 'peri-peri-chicken', image_url: '/s.jpg',
  sort_order: 1, categories: [category()], ...over,
})

describe('normalizeTree', () => {
  it('returns an empty list for a missing or malformed payload', () => {
    expect(normalizeTree(null)).toEqual([])
    expect(normalizeTree({})).toEqual([])
    expect(normalizeTree({ sections: 'nope' })).toEqual([])
  })

  it('keeps a section that has categories with deals', () => {
    const tree = normalizeTree({ sections: [section()] })
    expect(tree).toHaveLength(1)
    expect(tree[0].categories).toHaveLength(1)
    expect(tree[0].categories[0].deals).toHaveLength(1)
  })

  it('drops a category with no deals, so the page never links to an empty category', () => {
    const tree = normalizeTree({ sections: [section({ categories: [category({ deals: [] })] })] })
    expect(tree).toEqual([])
  })

  it('drops a section whose categories all lost their deals', () => {
    const tree = normalizeTree({
      sections: [
        section({ id: 'empty', slug: 'empty', categories: [category({ deals: [] })] }),
        section(),
      ],
    })
    expect(tree.map((s) => s.slug)).toEqual(['peri-peri-chicken'])
  })

  it('falls back to the shared placeholder when an image is missing', () => {
    const tree = normalizeTree({
      sections: [section({
        image_url: '',
        categories: [category({ image_url: null, deals: [deal({ image_url: null })] })],
      })],
    })
    expect(tree[0].image_url).toContain('unsplash')
    expect(tree[0].categories[0].image_url).toContain('unsplash')
    expect(tree[0].categories[0].deals[0].image_url).toContain('unsplash')
  })

  it('coerces a numeric price sent as a string and preserves null', () => {
    const tree = normalizeTree({
      sections: [section({
        categories: [category({ deals: [deal({ price: '9.49' }), deal({ id: 'd2', price: null })] })],
      })],
    })
    const prices = tree[0].categories[0].deals.map((d) => d.price)
    expect(prices).toEqual([9.49, null])
  })
})

describe('formatPrice', () => {
  it('always shows two decimal places', () => {
    expect(formatPrice(9)).toBe('£9.00')
    expect(formatPrice(9.49)).toBe('£9.49')
  })

  it('shows a dash rather than NaN when there is no price', () => {
    expect(formatPrice(null)).toBe('—')
    expect(formatPrice(undefined)).toBe('—')
  })
})

describe('descriptionLines', () => {
  it('splits a multi-line description and drops blanks', () => {
    expect(descriptionLines('5 x Strips\n\n1 x Drink \n1 x Fries')).toEqual(['5 x Strips', '1 x Drink', '1 x Fries'])
  })

  it('returns nothing for a null description', () => {
    expect(descriptionLines(null)).toEqual([])
  })
})

describe('dealLines (recipe fallback)', () => {
  it('uses the description lines when the deal has them', () => {
    const lines = dealLines({
      description: '1 x Half Chicken\n3 x Strips',
      config: { slots: [{ label: 'Ignored', min_qty: 9 }] },
    })
    expect(lines).toEqual(['1 x Half Chicken', '3 x Strips'])
  })

  it('builds the lines from config.slots when the description is blank', () => {
    const lines = dealLines({
      description: null,
      config: {
        slots: [
          { label: 'Burger', min_qty: 1 },
          { label: 'Drinks', min_qty: 1 },
          { label: 'Fries', min_qty: 2 },
        ],
      },
    })
    expect(lines).toEqual(['1 x Burger', '1 x Drinks', '2 x Fries'])
  })

  it('falls back to the config.groups shape the seeded bundles actually use', () => {
    const lines = dealLines({
      description: '',
      config: {
        price: 20.99,
        groups: [
          { label: 'Half Chicken', min_qty: 1, max_qty: 1, item_ids: ['h1'] },
          { label: 'Strips', min_qty: 3, max_qty: 3, item_ids: ['s1'] },
          { label: 'Fries', min_qty: 2, max_qty: 2, item_ids: ['f1'] },
        ],
      },
    })
    expect(lines).toEqual(['1 x Half Chicken', '3 x Strips', '2 x Fries'])
  })

  it('reads qty when a slot stores it as qty, and defaults to 1', () => {
    const lines = dealLines({
      description: null,
      config: { slots: [{ label: 'Wings', qty: 6 }, { label: 'Drink' }] },
    })
    expect(lines).toEqual(['6 x Wings', '1 x Drink'])
  })

  it('prefers slots over groups when both are present', () => {
    const lines = dealLines({
      description: null,
      config: { slots: [{ label: 'Slot', min_qty: 2 }], groups: [{ label: 'Group', min_qty: 4 }] },
    })
    expect(lines).toEqual(['2 x Slot'])
  })

  it('trims the label, which the seed data pads with a trailing space', () => {
    const lines = dealLines({
      description: null,
      config: { slots: [{ label: 'Quarter Chicken ', min_qty: 1 }] },
    })
    expect(lines).toEqual(['1 x Quarter Chicken'])
  })

  it('drops slots with no label', () => {
    const lines = dealLines({
      description: null,
      config: { slots: [{ label: '  ', min_qty: 2 }, { label: 'Fries', min_qty: 1 }] },
    })
    expect(lines).toEqual(['1 x Fries'])
  })

  it('returns nothing when there is neither a description nor a config', () => {
    expect(dealLines({ description: null })).toEqual([])
    expect(dealLines({ description: null, config: null })).toEqual([])
    expect(dealLines({ description: null, config: {} })).toEqual([])
  })
})

describe('single-page section and category selection', () => {
  const tree = normalizeTree({
    sections: [
      section(),
      section({
        id: 's2', name: 'Meals for Sharing', slug: 'meals-for-sharing',
        categories: [
          category({ id: 'c2', name: 'BUCKETS', slug: 'bargain-buckets', deals: [deal({ id: 'd2' })] }),
          category({ id: 'c3', name: 'PLATTERS', slug: 'mega-platter', deals: [deal({ id: 'd3' }), deal({ id: 'd4' })] }),
        ],
      }),
    ],
  })

  // The page shows one section at a time and picks the first when the URL names none.
  const pickSection = (slug: string | null) => tree.find((s) => s.slug === slug) ?? tree[0] ?? null

  it('defaults to the first section so the page is never blank', () => {
    expect(pickSection(null)?.slug).toBe('peri-peri-chicken')
  })

  it('switches sections in place', () => {
    expect(pickSection('meals-for-sharing')?.id).toBe('s2')
  })

  it('falls back to the first section for an unknown slug in the query string', () => {
    expect(pickSection('does-not-exist')?.slug).toBe('peri-peri-chicken')
  })

  it('shows every category of the section when no category is selected', () => {
    const active = pickSection('meals-for-sharing')!
    expect(active.categories.map((c) => c.slug)).toEqual(['bargain-buckets', 'mega-platter'])
  })

  it('narrows to one category', () => {
    const active = pickSection('meals-for-sharing')!
    const only = active.categories.filter((c) => c.slug === 'mega-platter')
    expect(only).toHaveLength(1)
    expect(only[0].deals.map((d) => d.id)).toEqual(['d3', 'd4'])
  })

  it('counts deals across the whole section for the chip badge', () => {
    const active = pickSection('meals-for-sharing')!
    expect(active.categories.reduce((n, c) => n + c.deals.length, 0)).toBe(3)
  })

  it('treats a category that is not in this section as no match', () => {
    const active = pickSection('peri-peri-chicken')!
    expect(active.categories.filter((c) => c.slug === 'mega-platter')).toEqual([])
  })
})


describe('filterTree (deal search)', () => {
  const tree = normalizeTree({
    sections: [
      section({
        categories: [
          category({ id: 'c1', name: 'SINGLE PLATTER', slug: 'single-platter', deals: [deal({ id: 'd1', name: 'SINGLE PLATTER', description: '1 x Half Chicken' })] }),
          category({ id: 'c2', name: 'PERI WINGS', slug: 'peri-wings', deals: [deal({ id: 'd2', name: '6 WINGS', description: null }), deal({ id: 'd3', name: '10 WINGS', description: null })] }),
        ],
      }),
      section({
        id: 's2', name: 'Meals for Sharing', slug: 'meals-for-sharing',
        categories: [category({ id: 'c3', name: 'BUCKETS', slug: 'bargain-buckets', deals: [deal({ id: 'd4', name: 'BARGAIN BUCKET 4 + 2', description: 'chicken and fries' })] })],
      }),
    ],
  })

  it('returns the tree unchanged for an empty query', () => {
    expect(filterTree(tree, '')).toBe(tree)
    expect(filterTree(tree, '   ')).toBe(tree)
  })

  it('matches on the deal name, case-insensitively', () => {
    const out = filterTree(tree, 'wings')
    expect(out).toHaveLength(1)
    expect(out[0].categories[0].deals.map((d) => d.id)).toEqual(['d2', 'd3'])
  })

  it('matches on the description text', () => {
    const out = filterTree(tree, 'half chicken')
    expect(out[0].categories[0].deals[0].id).toBe('d1')
  })

  it('drops categories and sections left with no matches', () => {
    const out = filterTree(tree, 'bucket')
    expect(out.map((s) => s.slug)).toEqual(['meals-for-sharing'])
    expect(out[0].categories.map((c) => c.slug)).toEqual(['bargain-buckets'])
  })

  it('searches across every section, not just the active one', () => {
    const out = filterTree(tree, 'e')
    expect(out.map((s) => s.slug)).toEqual(['peri-peri-chicken', 'meals-for-sharing'])
  })

  it('returns nothing when no deal matches', () => {
    expect(filterTree(tree, 'zzzz')).toEqual([])
  })
})

describe('countDeals', () => {
  it('counts every deal across the section categories', () => {
    const tree = normalizeTree({
      sections: [section({
        categories: [
          category({ id: 'c1', deals: [deal({ id: 'a' }), deal({ id: 'b' })] }),
          category({ id: 'c2', slug: 'other', deals: [deal({ id: 'c' })] }),
        ],
      })],
    })
    expect(countDeals(tree[0])).toBe(3)
  })
})
