import { describe, it, expect } from 'vitest'
import { buildSummary, type SummaryItem } from './summary'
import type { PendingDeal } from '@/components/Cart/checkout-payload'

function line(over: Partial<SummaryItem> = {}): SummaryItem {
  return {
    menu_item_id: 'fries',
    name: 'Fries',
    price: 2.99,
    quantity: 1,
    totalPrice: 2.99,
    extras: [],
    removals: [],
    additions: [],
    ...over,
  }
}

const bucket: PendingDeal = {
  deal_id: 'd1',
  name: 'Variety Bucket 8pcs',
  price: 34.99,
  qty: 1,
  units: [
    ...Array.from({ length: 8 }, () => ({ item_id: 'meat', item_name: 'Chicken Meat', slot: 'Chicken' })),
    ...Array.from({ length: 8 }, () => ({ item_id: 'strip', item_name: 'Chicken Strips', slot: 'Chicken' })),
    ...Array.from({ length: 8 }, () => ({ item_id: 'wings', item_name: 'Spicy Wings', slot: 'Chicken' })),
    ...Array.from({ length: 4 }, () => ({ item_id: 'fries', item_name: 'Fries', slot: 'Side' })),
    { item_id: 'tango', item_name: 'Orange Tango 2L', slot: 'Drink' },
  ],
}

/** The 29 exploded rows checkout actually receives for that deal. */
const bucketRows: SummaryItem[] = bucket.units.map((u, i) =>
  line({ menu_item_id: u.item_id, name: u.item_name, price: 2.5, totalPrice: 2.5, quantity: 1, id: `r${i}` }),
)

describe('buildSummary', () => {
  it('collapses a 29-row deal into one card', () => {
    const s = buildSummary(bucketRows, [bucket])

    expect(s.deals).toHaveLength(1)
    expect(s.deals[0].name).toBe('Variety Bucket 8pcs')
    expect(s.deals[0].price).toBe(34.99)
    expect(s.deals[0].quantity).toBe(1)
    // Nothing left over: every row belonged to the deal.
    expect(s.standalone).toEqual([])
  })

  it('lists what is inside the deal once each, counted', () => {
    const s = buildSummary(bucketRows, [bucket])

    expect(s.deals[0].included).toEqual([
      { name: 'Chicken Meat', count: 8 },
      { name: 'Chicken Strips', count: 8 },
      { name: 'Spicy Wings', count: 8 },
      { name: 'Fries', count: 4 },
      { name: 'Orange Tango 2L', count: 1 },
    ])
  })

  it('prices the card at the deal price, not the sum of its parts', () => {
    const s = buildSummary(bucketRows, [bucket])

    expect(s.displaySubtotal).toBe(34.99)
    // What the payload sums to is untouched and still the inflated figure.
    expect(s.rowsSubtotal).toBeCloseTo(72.5, 2)
  })

  it('keeps standalone items that are not part of the deal', () => {
    const rows = [...bucketRows, line({ menu_item_id: 'drink', name: 'Pepsi', price: 1.5, totalPrice: 1.5, id: 'x' })]
    const s = buildSummary(rows, [bucket])

    expect(s.standalone).toHaveLength(1)
    expect(s.standalone[0].name).toBe('Pepsi')
    expect(s.displaySubtotal).toBeCloseTo(36.49, 2)
  })

  it('merges identical standalone lines into one row with a quantity', () => {
    const rows = [
      line({ id: 'a', quantity: 1, totalPrice: 2.99 }),
      line({ id: 'b', quantity: 1, totalPrice: 2.99 }),
      line({ id: 'c', quantity: 2, totalPrice: 5.98 }),
    ]
    const s = buildSummary(rows, [])

    expect(s.standalone).toHaveLength(1)
    expect(s.standalone[0].quantity).toBe(4)
    expect(s.standalone[0].total).toBeCloseTo(11.96, 2)
  })

  it('keeps different options on separate rows', () => {
    const rows = [
      line({ id: 'a', removals: [] }),
      line({ id: 'b', removals: ['Onion'] }),
    ]
    const s = buildSummary(rows, [])

    expect(s.standalone).toHaveLength(2)
  })

  it('reports deal savings only as a message, never as a subtracted line', () => {
    const s = buildSummary(bucketRows, [bucket])

    // rowsSubtotal - displaySubtotal is the real saving.
    expect(s.dealSaving).toBeCloseTo(37.51, 2)
    // There is deliberately no discounted total here: the Totals block subtracts
    // only promo/reward, so Subtotal − discounts + delivery = Total holds.
    expect(s.displaySubtotal).toBe(s.deals[0].price + s.standalone.reduce((x, i) => x + i.total, 0))
  })

  it('handles a cart with no deals at all', () => {
    const s = buildSummary([line({ id: 'a', quantity: 2, totalPrice: 5.98 })], [])

    expect(s.deals).toEqual([])
    expect(s.standalone).toHaveLength(1)
    expect(s.dealSaving).toBe(0)
    expect(s.displaySubtotal).toBeCloseTo(5.98, 2)
  })

  it('counts a deal bought twice as two units of the same card', () => {
    const twice: PendingDeal = { ...bucket, qty: 2 }
    const rows = [...bucketRows, ...bucketRows.map((r) => ({ ...r, id: `${r.id}b` }))]
    const s = buildSummary(rows, [twice])

    expect(s.deals).toHaveLength(1)
    expect(s.deals[0].quantity).toBe(2)
    expect(s.deals[0].price).toBe(34.99)
    expect(s.deals[0].lineTotal).toBeCloseTo(69.98, 2)
    // The card lists what is in ONE deal, not the doubled unit count.
    expect(s.deals[0].included[0]).toEqual({ name: 'Chicken Meat', count: 8 })
  })
})
