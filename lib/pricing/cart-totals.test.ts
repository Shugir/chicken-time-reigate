import { describe, it, expect } from 'vitest'
import { dealSaving, dealSavingOf } from './cart-totals'

// The four-line family order that showed three different savings at once.
const cart = {
  'deal:variety:[]': {
    qty: 1, removals: [], additions: [], extras: [],
    deal: {
      id: 'variety', name: 'VARIETY BUCKETS 8PCS', price: 34.99,
      units: [
        ...Array.from({ length: 8 }, () => ({ item_id: 'meal', slot: 'Chicken', selection: { removals: [], additions: [], extras: [] } })),
        ...Array.from({ length: 20 }, () => ({ item_id: 'wing', slot: 'Chicken', selection: { removals: [], additions: [], extras: [] } })),
        { item_id: 'drink', slot: 'Drink', selection: { removals: [], additions: [], extras: [] } },
      ],
    },
  },
  'deal:boneless:[]': {
    qty: 1, removals: [], additions: [], extras: [],
    deal: {
      id: 'boneless', name: 'BONELESS BUCKET REGULAR', price: 24.99,
      units: [
        ...Array.from({ length: 10 }, () => ({ item_id: 'popcorn', slot: 'Chicken', selection: { removals: [], additions: [], extras: [] } })),
        { item_id: 'fries', slot: 'Side', selection: { removals: [], additions: [], extras: [] } },
      ],
    },
  },
  'deal:fiery:[]': {
    qty: 1, removals: [], additions: [], extras: [],
    deal: {
      id: 'fiery', name: 'FIERY BUCKET', price: 22.99,
      units: [
        ...Array.from({ length: 12 }, () => ({ item_id: 'fierywing', slot: 'Chicken', selection: { removals: [], additions: [], extras: [] } })),
      ],
    },
  },
  wrap: { qty: 1, removals: [], additions: [], extras: [] },
}

const items = [
  { id: 'meal', name: 'Chicken Meal', price: 6.98, category: 'Chicken', is_available: true },
  { id: 'wing', name: 'Spicy Wings', price: 2.5, category: 'Chicken', is_available: true },
  { id: 'drink', name: 'Pepsi Max 2l', price: 2.99, category: 'Drinks', is_available: true },
  { id: 'popcorn', name: 'Popcorn Chicken', price: 3.29, category: 'Chicken', is_available: true },
  { id: 'fries', name: 'Fries', price: 2.99, category: 'Sides', is_available: true },
  { id: 'fierywing', name: 'Fiery Wings', price: 3.5, category: 'Chicken', is_available: true },
  { id: 'wrap', name: 'Burritos Wrap', price: 7.49, category: 'Wraps', is_available: true },
] as never[]

describe('dealSavingOf', () => {
  // sum(constituent menu prices) - sum(deal prices). Arithmetic, not a quote: every
  // screen must be able to reach this number without a round trip.
  it('is the menu value of the deal contents minus what the deals cost', () => {
    const varietyMenu = 8 * 6.98 + 20 * 2.5 + 2.99
    expect(dealSavingOf(cart['deal:variety:[]'], items)).toBe(Math.round((varietyMenu - 34.99) * 100) / 100)
  })

  it('adds up across every deal in the cart and ignores standalone lines', () => {
    const variety = dealSavingOf(cart['deal:variety:[]'], items)
    const boneless = dealSavingOf(cart['deal:boneless:[]'], items)
    const fiery = dealSavingOf(cart['deal:fiery:[]'], items)
    expect(dealSaving(cart, items)).toBe(Math.round((variety + boneless + fiery) * 100) / 100)
  })

  it('prices a unit at what the menu would charge, extras included', () => {
    const customised = {
      qty: 1,
      deal: {
        id: 'd', name: 'Deal', price: 5,
        units: [{ item_id: 'meal', slot: 'Chicken', selection: { spicy_level: undefined, extras: [{ name: 'Coke', price: 1.2, category: 'drinks_regular' }] } }],
      },
    }
    // 6.98 + 1.20 - 5.00
    expect(dealSavingOf(customised, items)).toBe(3.18)
  })

  it('scales with the number of boxes and never goes negative', () => {
    const doubled = { 'deal:variety:[]': { ...cart['deal:variety:[]'], qty: 2 } }
    expect(dealSaving(doubled, items)).toBe(Math.round(dealSavingOf(cart['deal:variety:[]'], items) * 2 * 100) / 100)

    const overpriced = {
      qty: 1,
      deal: { id: 'x', name: 'X', price: 50, units: [{ item_id: 'fries', slot: 'Side', selection: { extras: [] } }] },
    }
    expect(dealSavingOf(overpriced, items)).toBe(0)
  })

  it('is zero for an empty cart or a cart of standalone items', () => {
    expect(dealSaving({}, items)).toBe(0)
    expect(dealSaving({ wrap: { qty: 2 } }, items)).toBe(0)
  })
})
