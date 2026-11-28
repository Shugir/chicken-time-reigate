import { describe, it, expect } from 'vitest'
import { groupOrderItems } from './group-order-items'

const row = (item_name: string | null, quantity: number, unit_price: number, notes: string | null = null) => ({
  item_name,
  quantity,
  unit_price,
  notes,
})

describe('groupOrderItems', () => {
  it('merges identical rows into one line with a summed quantity', () => {
    const result = groupOrderItems([row('Spicy Wings', 1, 2.5), row('Spicy Wings', 1, 2.5), row('Spicy Wings', 1, 2.5)])

    expect(result.rows).toEqual([
      { key: expect.any(String), name: 'Spicy Wings', quantity: 3, unitPrice: 2.5, total: 7.5, note: null },
    ])
    expect(result.rowsSum).toBe(7.5)
  })

  it('collapses a deal exploded into 21 single-unit rows into 5 readable lines', () => {
    const exploded = [
      ...Array.from({ length: 6 }, () => row('Chicken Meal', 1, 4.5)),
      ...Array.from({ length: 6 }, () => row('Spicy Wings', 1, 3.0)),
      ...Array.from({ length: 6 }, () => row('Chicken Strips', 1, 3.5)),
      ...Array.from({ length: 2 }, () => row('Fries', 1, 2.5)),
      row('Pepsi 2L', 1, 2.0),
    ]

    const result = groupOrderItems(exploded)

    expect(result.rows).toHaveLength(5)
    expect(result.rows.map((r) => `${r.quantity}x ${r.name}`)).toEqual([
      '6x Chicken Meal',
      '6x Spicy Wings',
      '6x Chicken Strips',
      '2x Fries',
      '1x Pepsi 2L',
    ])
  })

  it('keeps a free reward line apart from the same paid item', () => {
    const result = groupOrderItems([row('Spicy Wings', 1, 2.5), row('Spicy Wings', 1, 0, 'Free reward item')])

    expect(result.rows).toHaveLength(2)
    expect(result.rows[1]).toMatchObject({ name: 'Spicy Wings', quantity: 1, unitPrice: 0, note: 'Free reward item' })
  })

  it('keeps the same item at different prices on separate lines', () => {
    const result = groupOrderItems([row('Fries', 1, 2.5), row('Fries', 2, 2.0)])

    expect(result.rows).toHaveLength(2)
    expect(result.rows.map((r) => r.total)).toEqual([2.5, 4.0])
  })

  it('sums rows that disagree with the amount paid, and says so', () => {
    // A £25.99 deal whose parts list at £73: the receipt cannot show line prices.
    const result = groupOrderItems(
      [
        ...Array.from({ length: 6 }, () => row('Chicken Meal', 1, 4.5)),
        ...Array.from({ length: 6 }, () => row('Spicy Wings', 1, 3.0)),
        ...Array.from({ length: 6 }, () => row('Chicken Strips', 1, 3.5)),
        ...Array.from({ length: 2 }, () => row('Fries', 1, 2.5)),
        row('Pepsi 2L', 1, 2.0),
      ],
      25.99,
    )

    // 6×4.50 + 6×3.00 + 6×3.50 + 2×2.50 + 2.00 = 73.00
    expect(result.rowsSum).toBe(73)
    // A deal must have taken the difference off, because rows exceed what was paid.
    expect(result.dealPricingApplied).toBe(true)
  })

  it('claims no deal when the rows add up to exactly what was paid', () => {
    // 4.5 + 2.5 + 2.0 = 9.00 charged, e.g. collection with no discount.
    const result = groupOrderItems([row('Chicken Meal', 1, 4.5), row('Fries', 1, 2.5), row('Pepsi 2L', 1, 2.0)], 9)

    expect(result.rowsSum).toBe(9)
    expect(result.dealPricingApplied).toBe(false)
  })

  it('treats a total above the item sum as delivery or fees, not a deal', () => {
    const result = groupOrderItems([row('Chicken Meal', 2, 4.5)], 11.99)

    expect(result.rowsSum).toBe(9)
    expect(result.dealPricingApplied).toBe(false)
  })

  it('only tells the rows total apart from the paid total when one is known', () => {
    const result = groupOrderItems([row('Fries', 1, 2.5)])

    expect(result.rowsSum).toBe(2.5)
    expect(result.dealPricingApplied).toBe(false)
  })

  it('never lets a floating-point residue fake a deal', () => {
    // 0.1 + 0.2 sums to 0.30000000000000004 in binary.
    const result = groupOrderItems([row('Dip', 1, 0.1), row('Sauce', 1, 0.2)], 0.3)

    expect(result.dealPricingApplied).toBe(false)
  })

  it('supplies a readable name for a nameless catalogue row', () => {
    const result = groupOrderItems([row(null, 1, 1.0)])

    expect(result.rows[0].name).toBe('Item')
  })

  it('returns nothing for an empty order without claiming a deal', () => {
    const result = groupOrderItems([], 0)

    expect(result.rows).toEqual([])
    expect(result.rowsSum).toBe(0)
    expect(result.dealPricingApplied).toBe(false)
  })
})
