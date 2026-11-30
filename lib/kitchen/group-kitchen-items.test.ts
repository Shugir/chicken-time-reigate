import { describe, it, expect } from 'vitest'
import { groupKitchenItems, type KitchenItem } from './group-kitchen-items'

const item = (over: Partial<KitchenItem> = {}): KitchenItem => ({
  id: 'i1',
  item_name: 'Chicken Meal',
  quantity: 1,
  unit_price: 4.5,
  extras: [],
  removals: [],
  spicy_level: null,
  additions: [],
  notes: null,
  ...over,
})

describe('groupKitchenItems', () => {
  it('merges identical units into one line with a combined quantity', () => {
    const lines = groupKitchenItems([item(), item({ id: 'i2' }), item({ id: 'i3' })])
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatchObject({ name: 'Chicken Meal', quantity: 3 })
  })

  it('merges units whose quantity is already more than one', () => {
    const lines = groupKitchenItems([item({ quantity: 2 }), item({ id: 'i2', quantity: 4 })])
    expect(lines[0].quantity).toBe(6)
  })

  it('keeps different products apart', () => {
    const lines = groupKitchenItems([item(), item({ id: 'i2', item_name: 'Fries' })])
    expect(lines.map((l) => l.name)).toEqual(['Chicken Meal', 'Fries'])
  })

  it('keeps the same product with different spice levels apart', () => {
    const lines = groupKitchenItems([item({ spicy_level: 'Hot' }), item({ id: 'i2', spicy_level: 'Mild' })])
    expect(lines).toHaveLength(2)
  })

  it('keeps the same product with different extras apart', () => {
    const lines = groupKitchenItems([
      item({ extras: [{ name: 'Bacon', price: 1.5, qty: 1 }] }),
      item({ id: 'i2' }),
    ])
    expect(lines).toHaveLength(2)
  })

  it('treats extras in a different order as the same, so they still merge', () => {
    const a = { name: 'Bacon', price: 1.5, qty: 1 }
    const b = { name: 'Mayo', price: 0.3, qty: 1 }
    const lines = groupKitchenItems([
      item({ extras: [a, b] }),
      item({ id: 'i2', extras: [b, a] }),
    ])
    expect(lines).toHaveLength(1)
  })

  it('keeps different item notes apart so the kitchen never misses one', () => {
    const lines = groupKitchenItems([item({ notes: 'No onions' }), item({ id: 'i2', notes: null })])
    expect(lines).toHaveLength(2)
  })

  it('keeps different removals apart', () => {
    const lines = groupKitchenItems([item({ removals: ['Lettuce'] }), item({ id: 'i2', removals: [] })])
    expect(lines).toHaveLength(2)
  })

  it('carries the customisations through for display', () => {
    const lines = groupKitchenItems([
      item({ spicy_level: 'Hot', extras: [{ name: 'Bacon', price: 1.5, qty: 1 }], notes: 'Cut in half' }),
    ])
    expect(lines[0]).toMatchObject({
      spicy: 'Hot',
      notes: 'Cut in half',
      customisations: expect.arrayContaining(['Hot', 'Bacon']),
    })
  })

  it('keeps line pricing exact', () => {
    const lines = groupKitchenItems([item({ quantity: 2, unit_price: 4.5 }), item({ id: 'i2' })])
    expect(lines[0].lineTotal).toBe(13.5)
  })

  it('preserves the encounter order of first appearance', () => {
    const lines = groupKitchenItems([
      item({ item_name: 'Fries' }),
      item({ id: 'i2' }),
      item({ id: 'i3', item_name: 'Fries' }),
    ])
    expect(lines.map((l) => l.name)).toEqual(['Fries', 'Chicken Meal'])
    expect(lines[0].quantity).toBe(2)
  })

  it('handles a null item name without merging it into named lines', () => {
    const lines = groupKitchenItems([item({ item_name: null }), item({ id: 'i2', item_name: 'Fries' })])
    expect(lines).toHaveLength(2)
  })
})
