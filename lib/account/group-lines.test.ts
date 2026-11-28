import { describe, it, expect } from 'vitest'
import { groupAccountLines } from './group-lines'
import type { OrderItem } from '@/components/account/types'

function item(over: Partial<OrderItem> & { id: string }): OrderItem {
  return {
    menu_item_id: null,
    item_name: 'Chicken Meal',
    quantity: 1,
    unit_price: 4.5,
    extras: null,
    removals: null,
    spicy_level: null,
    additions: null,
    notes: null,
    ...over,
  }
}

/** A deal checkout stores one row per unit — 6 of these are one thing ordered. */
function exploded(count: number, over: Partial<OrderItem> = {}): OrderItem[] {
  return Array.from({ length: count }, (_, i) =>
    item({ id: `row-${i}`, ...over }),
  )
}

describe('groupAccountLines', () => {
  it('collapses one-row-per-unit deal rows into a single line', () => {
    const { lines: rows } = groupAccountLines(exploded(6), 25.99)

    expect(rows).toHaveLength(1)
    expect(rows[0]?.name).toBe('Chicken Meal')
    expect(rows[0]?.quantity).toBe(6)
  })

  it('keeps different food apart', () => {
    const items = [
      ...exploded(6, { item_name: 'Chicken Meal' }),
      ...exploded(6, { item_name: 'Spicy Wings', id: 'x' }),
    ]
    // Give the wings distinct ids so React keys stay unique after grouping.
    items.forEach((row, index) => { row.id = `r-${index}` })

    const { lines: rows } = groupAccountLines(items, 25.99)

    expect(rows.map((r) => [r.name, r.quantity])).toEqual([
      ['Chicken Meal', 6],
      ['Spicy Wings', 6],
    ])
  })

  it('never merges a free reward line into the paid line for the same food', () => {
    const items = [
      item({ id: 'paid', unit_price: 4.5 }),
      item({ id: 'free', unit_price: 0, notes: 'Free reward item' }),
    ]

    const { lines: rows } = groupAccountLines(items, 4.5)

    expect(rows).toHaveLength(2)
    expect(rows.find((r) => r.unitPrice === 0)?.note).toBe('Free reward item')
  })

  it('flags deal pricing for an exploded deal priced above what was charged', () => {
    // 21 rows at menu price is £94.50 shown against a £25.99 charge.
    const { rowsSum, dealPricingApplied } = groupAccountLines(exploded(21), 25.99)

    expect(rowsSum).toBe(94.5)
    expect(dealPricingApplied).toBe(true)
  })

  it('reports deal pricing applied when the displayed rows exceed the paid total', () => {
    const items = [
      item({ id: 'a', item_name: 'Chicken Meal', quantity: 6, unit_price: 4.5 }),
      item({ id: 'b', item_name: 'Spicy Wings', quantity: 6, unit_price: 4.5 }),
    ]

    const { rowsSum, dealPricingApplied } = groupAccountLines(items, 25.99)

    expect(rowsSum).toBe(54)
    expect(dealPricingApplied).toBe(true)
  })

  it('does not call a half-penny float residue a deal', () => {
    const items = [
      item({ id: 'a', unit_price: 0.1 }),
      item({ id: 'b', unit_price: 0.2 }),
    ]

    const { dealPricingApplied } = groupAccountLines(items, 0.3)

    expect(dealPricingApplied).toBe(false)
  })

  it('uses a stable key per grouped line', () => {
    const { lines: rows } = groupAccountLines(exploded(3), 13.5)
    expect(rows[0]?.key).toBe('Chicken Meal|450|')
  })

  // A jsonb column can hold '{}' or a bare string. `.map` on that throws and takes
  // the whole account page down, so a malformed row must not break rendering.
  it('does not throw when a modifier column is not an array', () => {
    const items = [
      item({
        id: 'bad',
        removals: {} as unknown as string[],
        additions: 'extra' as unknown as string[],
        extras: { name: 'x' } as unknown as OrderItem['extras'],
      }),
    ]

    expect(() => groupAccountLines(items, 4.5)).not.toThrow()
    expect(groupAccountLines(items, 4.5).lines[0]?.modifiers).toEqual([])
  })
})
