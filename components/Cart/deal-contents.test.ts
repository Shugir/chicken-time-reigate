import { describe, it, expect } from 'vitest'
import { dealContents, formatRouterOption } from './deal-contents'
import type { DealUnit } from './deal-lines'
import type { MenuItem } from '@/lib/menu-items'

const items = [
  { id: 'meal', name: 'Chicken Meal', price: 6.98, category: 'Chicken', is_available: true },
  { id: 'wing', name: 'Spicy Wings', price: 2.5, category: 'Chicken', is_available: true },
  { id: 'drink', name: 'Coke Zero 330ml', price: 1.5, category: 'Drinks', is_available: true },
] as MenuItem[]

const plain = (item_id: string, slot: string): DealUnit => ({
  item_id, slot, selection: { removals: [], additions: [], extras: [] },
})

describe('dealContents', () => {
  // The drawer has to show what is inside a deal the way it shows a standalone item:
  // red removal chips and green addition chips, under the item they belong to.
  it('lists the contents counted, in the order they were picked', () => {
    const rows = dealContents([plain('meal', 'Chicken'), plain('wing', 'Chicken'), plain('drink', 'Drink')], items)

    expect(rows.map(({ key: _key, ...row }) => row)).toEqual([
      { name: 'Chicken Meal', quantity: 1, removals: [], additions: [], notes: null },
      { name: 'Spicy Wings', quantity: 1, removals: [], additions: [], notes: null },
      { name: 'Coke Zero 330ml', quantity: 1, removals: [], additions: [], notes: null },
    ])
    expect(new Set(rows.map((r) => r.key)).size).toBe(3)
  })

  it('splits a customised unit out of its identical siblings', () => {
    // Seven plain Chicken Meals and one with two changes: the customer sees 7× and 1×.
    const units = [
      ...Array.from({ length: 7 }, () => plain('meal', 'Chicken')),
      {
        item_id: 'meal', slot: 'Chicken',
        selection: { removals: ['Peri peri rice'], additions: ['Regular'], extras: [{ name: 'Coke Zero 330ml', price: 1.5, category: 'drinks_regular' }] },
      },
    ]
    const rows = dealContents(units, items)

    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({ name: 'Chicken Meal', quantity: 7, removals: [], additions: [] })
    // Removals read as the drawer's standalone chips do: the bare ingredient.
    expect(rows[1]).toMatchObject({
      name: 'Chicken Meal',
      quantity: 1,
      removals: ['Peri peri rice'],
      additions: ['Regular', 'Coke Zero 330ml'],
    })
  })

  it('carries a unit note on that unit alone', () => {
    const units = [
      plain('meal', 'Chicken'),
      plain('meal', 'Chicken'),
      { item_id: 'meal', slot: 'Chicken', selection: { removals: [], additions: [], extras: [], notes: 'extra crispy' } },
    ]
    const rows = dealContents(units, items)

    expect(rows).toHaveLength(2)
    expect(rows.find((r) => r.notes)?.quantity).toBe(1)
    expect(rows.find((r) => !r.notes)?.quantity).toBe(2)
  })

  it('multiplies by the number of boxes', () => {
    const rows = dealContents([plain('meal', 'Chicken'), { ...plain('wing', 'Chicken'), selection: { removals: ['Onion'], additions: [], extras: [] } }], items, 3)

    expect(rows[0].quantity).toBe(3)
    expect(rows[1]).toMatchObject({ name: 'Spicy Wings', quantity: 3, removals: ['Onion'] })
  })

  it('falls back to the slot label when the menu item is gone', () => {
    const rows = dealContents([plain('deleted', 'Chicken')], items)
    expect(rows[0].name).toBe('Chicken')
  })

  it('formats a routed modifier choice with its group', () => {
    // A slot that asks for a side or drink records the choice as "Regular"/"Large".
    expect(formatRouterOption('Regular')).toBe('Regular')
    expect(formatRouterOption('  Large  ')).toBe('Large')
    expect(formatRouterOption('')).toBe('')
  })
})
