import { describe, it, expect } from 'vitest'
import { buildSummary } from './summary'
import type { PendingDeal } from '@/components/Cart/checkout-payload'

/**
 * The E2E seed: twelve wing rows belonging to one deal, plus four standalone
 * fries. This mirrors a real "Variety Bucket" cart so a grouping regression that
 * only shows up with repeated units is caught here, not in a browser.
 */
const deal: PendingDeal = {
  deal_id: 'variety-bucket',
  name: 'Variety Bucket 8pcs',
  price: 34.99,
  qty: 1,
  units: Array.from({ length: 12 }, () => ({ item_id: 'wings', item_name: 'Spicy Wings', slot: 'Chicken' })),
}

const wingRow = {
  menu_item_id: 'wings',
  name: 'Spicy Wings',
  price: 2.5,
  quantity: 1,
  totalPrice: 2.5,
  extras: [],
  removals: [],
  additions: [],
}

const friesRow = {
  menu_item_id: 'fries',
  name: 'Fries',
  price: 2.99,
  quantity: 1,
  totalPrice: 2.99,
  extras: [],
  removals: [],
  additions: [],
}

describe('buildSummary with repeated units', () => {
  it('consumes every unit row of the deal, leaving none as standalone', () => {
    const s = buildSummary(
      [...Array.from({ length: 12 }, () => wingRow), ...Array.from({ length: 4 }, () => friesRow)],
      [deal],
    )

    expect(s.deals).toHaveLength(1)
    expect(s.deals[0].included).toEqual([{ name: 'Spicy Wings', count: 12 }])
    expect(s.standalone.map((r) => r.name)).toEqual(['Fries'])
  })

  it('reports the saving the deal really made', () => {
    const s = buildSummary(
      [...Array.from({ length: 12 }, () => wingRow), ...Array.from({ length: 4 }, () => friesRow)],
      [deal],
    )

    // 12 × £2.50 + 4 × £2.99 = £41.96 of rows, shown as £34.99 + £11.96.
    expect(s.rowsSubtotal).toBeCloseTo(41.96, 2)
    expect(s.displaySubtotal).toBeCloseTo(46.95, 2)
    // No saving here: the deal card costs more than the rows it folds up, so the
    // UI must not claim one. A saving only appears when rows exceed the card.
    expect(s.dealSaving).toBe(0)
  })

  it('shows a saving when the folded rows are worth more than the card', () => {
    const pricier = { ...wingRow, price: 4.5, totalPrice: 4.5 }
    const s = buildSummary(
      [...Array.from({ length: 8 }, () => pricier), ...Array.from({ length: 4 }, () => friesRow)],
      [{ ...deal, units: deal.units.slice(0, 8) }],
    )

    // 8 × £4.50 = £36.00 of rows against a £34.99 card.
    expect(s.displaySubtotal).toBeCloseTo(46.95, 2)
    expect(s.rowsSubtotal).toBeCloseTo(47.96, 2)
    expect(s.dealSaving).toBeCloseTo(1.01, 2)
  })
})
