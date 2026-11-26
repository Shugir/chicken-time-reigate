import { describe, it, expect } from 'vitest'
import { addDealLine, dealIdOfKey, dealLinePrice, isDealKey, unitCounts, unitsFromPicks, type DealUnit } from './deal-lines'
import type { CartEntry } from './types'
import type { Deal } from '@/lib/deal-engine'

const burger = { id: 'b1', price: 5.49, category: 'burgers', is_available: true }
const fries = { id: 'f1', price: 2.5, category: 'fries-sides', is_available: true }
const items = [burger, fries].map((i) => ({ ...i, name: i.id })) as never[]

const units: DealUnit[] = [
  { item_id: 'b1', slot: 'Burgers', selection: { removals: [], additions: [], extras: [] } },
  { item_id: 'f1', slot: 'Fries', selection: { removals: [], additions: [], extras: [] } },
]

const meal: Deal = {
  id: 'd1', type: 'bundle', name: 'Meal', is_active: true,
  config: { price_type: 'fixed', price: 6.99, groups: [
    { label: 'Burgers', min_qty: 1, max_qty: 1, item_ids: ['b1'] },
    { label: 'Fries', min_qty: 1, max_qty: 1, item_ids: ['f1'] },
  ] },
}

describe('deal lines', () => {
  it('keys a deal line by deal and units, and reads the id back', () => {
    const cart = addDealLine({} as Record<string, CartEntry>, { id: 'd1', name: 'Meal', price: 6.99, units, imageUrl: null })
    const [key] = Object.keys(cart)
    expect(isDealKey(key)).toBe(true)
    expect(dealIdOfKey(key)).toBe('d1')
    expect(cart[key].qty).toBe(1)
  })

  it('merges an identical deal and keeps different ones apart', () => {
    const one = addDealLine({} as Record<string, CartEntry>, { id: 'd1', name: 'Meal', price: 6.99, units, imageUrl: null })
    const twice = addDealLine(one, { id: 'd1', name: 'Meal', price: 6.99, units, imageUrl: null })
    expect(Object.values(twice)[0].qty).toBe(2)
    const swapped = addDealLine(one, { id: 'd2', name: 'Other', price: 6.99, units, imageUrl: null })
    expect(Object.keys(swapped)).toHaveLength(2)
  })

  it('prices the units at the deal price, not the menu total', () => {
    expect(dealLinePrice(units, meal, items)).toBeCloseTo(6.99, 2)
  })

  it('builds one unit per pick, tagged with its slot label', () => {
    const built = unitsFromPicks(
      [{ label: 'Burgers' }, { label: 'Fries' }],
      {
        0: [{ item_id: 'b1', selection: { spicy_level: 'Hot', removals: ['Lettuce'], additions: [], extras: [], notes: 'x' } }],
        1: [{ item_id: 'f1', selection: { removals: [], additions: [], extras: [] } }, { item_id: 'f1', selection: { removals: [], additions: [], extras: [] } }],
      },
    )
    expect(built.map((u) => u.slot)).toEqual(['Burgers', 'Fries', 'Fries'])
    expect(built[0].selection).toMatchObject({ spicy_level: 'Hot', removals: ['Lettuce'], notes: 'x' })
  })

  it('counts units by item name, each name once, in first-picked order', () => {
    const repeated = [...units, units[1], { ...units[0], slot: 'Chicken Pieces' }, { ...units[0], slot: 'Chicken Pieces' }]
    expect(unitCounts(repeated, items)).toEqual([['b1', 3], ['f1', 2]])
  })

  it('groups two different items in the same slot apart', () => {
    const sameSlot = [units[1], { ...units[0], slot: 'Fries' }]
    expect(unitCounts(sameSlot, items)).toEqual([['f1', 1], ['b1', 1]])
  })
})
