import { describe, it, expect } from 'vitest'
import { buildReorderLines, type ReorderItem, type ReorderMenuRow } from './reorder'

function item(over: Partial<ReorderItem> = {}): ReorderItem {
  return {
    menu_item_id: 'b1',
    item_name: 'Classic Burger',
    quantity: 1,
    unit_price: 8,
    extras: null,
    removals: null,
    spicy_level: null,
    additions: null,
    notes: null,
    ...over,
  }
}

function row(over: Partial<ReorderMenuRow> = {}): ReorderMenuRow {
  return {
    id: 'b1',
    name: 'Classic Burger',
    price: 9,
    is_available: true,
    extras: null,
    spicy_levels: null,
    ...over,
  }
}

describe('buildReorderLines', () => {
  it('rebuilds a plain line at the current menu price', () => {
    const result = buildReorderLines([item({ quantity: 2, unit_price: 8 })], [row({ price: 9 })])

    expect(result.lines).toHaveLength(1)
    expect(result.lines[0]).toMatchObject({ menu_item_id: 'b1', quantity: 2 })
    expect(result.dropped).toEqual([])
    expect(result.allUnavailable).toBe(false)
  })

  it('flags an item that left the menu and leaves it out', () => {
    const result = buildReorderLines([item(), item({ menu_item_id: 'x9', item_name: 'Gone' })], [row()])

    expect(result.lines).toHaveLength(1)
    expect(result.dropped).toEqual(['Gone'])
  })

  it('flags an item marked unavailable even though the row exists', () => {
    const result = buildReorderLines([item()], [row({ is_available: false })])

    expect(result.lines).toEqual([])
    expect(result.dropped).toEqual(['Classic Burger'])
    expect(result.allUnavailable).toBe(true)
  })

  it('flags an item with no menu_item_id at all', () => {
    const result = buildReorderLines([item({ menu_item_id: null })], [row()])

    expect(result.lines).toEqual([])
    expect(result.dropped).toEqual(['Classic Burger'])
  })

  it('reports allUnavailable when nothing can be reordered', () => {
    const result = buildReorderLines([item({ menu_item_id: 'gone' })], [row()])

    expect(result.lines).toEqual([])
    expect(result.allUnavailable).toBe(true)
  })

  it('keeps removals and additions', () => {
    const result = buildReorderLines(
      [item({ removals: ['Onion'], additions: ['Cheese'] })],
      [row()],
    )

    expect(result.lines[0].removals).toEqual(['Onion'])
    expect(result.lines[0].additions).toEqual(['Cheese'])
  })

  it('carries the notes through trimmed, dropping an empty one', () => {
    expect(buildReorderLines([item({ notes: ' extra sauce ' })], [row()]).lines[0].notes).toBe('extra sauce')
    expect(buildReorderLines([item({ notes: '   ' })], [row()]).lines[0].notes).toBeUndefined()
  })

  it('drops a spicy level the item no longer offers', () => {
    const result = buildReorderLines(
      [item({ spicy_level: 'Hot' })],
      [row({ spicy_levels: [{ name: 'Mild', price: 0 }] })],
    )

    expect(result.lines[0].spicy_level).toBeUndefined()
  })

  it('keeps a spicy level the item still offers', () => {
    const result = buildReorderLines(
      [item({ spicy_level: 'Hot' })],
      [row({ spicy_levels: [{ name: 'Mild', price: 0 }, { name: 'Hot', price: 0 }] })],
    )

    expect(result.lines[0].spicy_level).toBe('Hot')
  })

  it('treats an empty order as all unavailable rather than a success', () => {
    const result = buildReorderLines([], [row()])

    expect(result.lines).toEqual([])
    expect(result.allUnavailable).toBe(true)
  })
})
