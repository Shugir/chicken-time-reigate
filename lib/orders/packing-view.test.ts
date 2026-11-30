import { describe, it, expect } from 'vitest'
import { buildPackingView, type PackingItem } from './packing-view'

const item = (over: Partial<PackingItem> & { id: string }): PackingItem => ({
  item_name: 'Chicken Meal',
  quantity: 1,
  unit_price: 4.5,
  extras: [],
  removals: [],
  spicy_level: null,
  additions: [],
  notes: null,
  deal_id: null,
  ...over,
})

describe('buildPackingView', () => {
  it('puts deal items in packs and the rest in individuals', () => {
    const view = buildPackingView([
      item({ id: '1', item_name: 'Chicken Meal', deal_id: 'd1' }),
      item({ id: '2', item_name: 'Fries', deal_id: null }),
    ])
    expect(view.packs).toHaveLength(1)
    expect(view.packs[0].lines.map((l) => l.name)).toEqual(['Chicken Meal'])
    expect(view.individuals.lines.map((l) => l.name)).toEqual(['Fries'])
  })

  it('groups identical uncustomised children into one line', () => {
    const view = buildPackingView([
      item({ id: '1', item_name: 'Chicken Meal', deal_id: 'd1' }),
      item({ id: '2', item_name: 'Chicken Meal', deal_id: 'd1' }),
      item({ id: '3', item_name: 'Chicken Meal', deal_id: 'd1' }),
      item({ id: '4', item_name: 'Fries', deal_id: 'd1' }),
    ])
    expect(view.packs[0].lines).toHaveLength(2)
    expect(view.packs[0].lines[0]).toMatchObject({ name: 'Chicken Meal', quantity: 3 })
  })

  it('separates a customised child onto its own line inside the same pack', () => {
    const view = buildPackingView([
      item({ id: '1', item_name: 'Chicken Meal', deal_id: 'd1' }),
      item({ id: '2', item_name: 'Chicken Meal', deal_id: 'd1', additions: ['Coke Zero 330ml'] }),
    ])
    const lines = view.packs[0].lines
    expect(lines).toHaveLength(2)
    expect(lines[1]).toMatchObject({ name: 'Chicken Meal', customisations: ['+ Coke Zero 330ml'] })
  })

  it('keeps two differently customised instances of one deal as separate packs', () => {
    // Same deal twice, one box with a note: they cannot share one pack.
    const view = buildPackingView([
      item({ id: '1', item_name: 'Chicken Meal', deal_id: 'd1', deal_instance: 1, notes: 'no mayo' }),
      item({ id: '2', item_name: 'Fries', deal_id: 'd1', deal_instance: 1, notes: 'no mayo' }),
      item({ id: '3', item_name: 'Chicken Meal', deal_id: 'd1', deal_instance: 2 }),
      item({ id: '4', item_name: 'Fries', deal_id: 'd1', deal_instance: 2 }),
    ])
    expect(view.packs).toHaveLength(2)
    expect(view.packs[0].lines.map((l) => l.notes)).toEqual(['no mayo', 'no mayo'])
    expect(view.packs[1].lines.map((l) => l.name)).toEqual(['Chicken Meal', 'Fries'])
  })

  it('reports the pack quantity so the packer counts boxes', () => {
    // Two identical boxes: each is one meal + two fries, so the counts are 2 and 4.
    const view = buildPackingView(
      [
        item({ id: '1', item_name: 'Chicken Meal', quantity: 2, deal_id: 'd1' }),
        item({ id: '2', item_name: 'Fries', quantity: 4, deal_id: 'd1' }),
      ],
      { slotMinimums: { 'Chicken Meal': 1, Fries: 2 } },
    )
    expect(view.packs[0].quantity).toBe(2)
  })

  it('reports one box when the order carries no slot config to count from', () => {
    // Legacy rows cannot be summed reliably, so never claim more boxes than known.
    const view = buildPackingView([
      item({ id: '1', item_name: 'Chicken Meal', quantity: 8, deal_id: 'd1' }),
    ])
    expect(view.packs[0].quantity).toBe(1)
  })

  it('never merges the same name across two different deals', () => {
    const view = buildPackingView([
      item({ id: '1', item_name: 'Chicken Meal', deal_id: 'd1' }),
      item({ id: '2', item_name: 'Chicken Meal', deal_id: 'd2' }),
    ])
    expect(view.packs).toHaveLength(2)
    expect(view.packs.map((p) => p.itemCount)).toEqual([1, 1])
  })

  it('groups identical individuals', () => {
    const view = buildPackingView([
      item({ id: '1', item_name: 'Fries', deal_id: null }),
      item({ id: '2', item_name: 'Fries', deal_id: null }),
    ])
    expect(view.individuals.lines[0]).toMatchObject({ name: 'Fries', quantity: 2 })
  })

  it('keeps a customised individual apart with its modifiers and note', () => {
    const view = buildPackingView([
      item({ id: '1', item_name: 'BBQ Fillet Burger', deal_id: null, spicy_level: 'Normal', additions: ['Cheese Slice'] }),
      item({ id: '2', item_name: 'BBQ Fillet Burger', deal_id: null }),
    ])
    expect(view.individuals.lines).toHaveLength(2)
    expect(view.individuals.lines[0].customisations).toEqual(['Normal', '+ Cheese Slice'])
  })

  it('shows removals as NO …', () => {
    const view = buildPackingView([item({ id: '1', removals: ['Onions'], deal_id: null })])
    expect(view.individuals.lines[0].customisations).toEqual(['NO ONIONS'])
  })

  it('never doubles the + when the stored addition already carries one', () => {
    const view = buildPackingView([item({ id: '1', additions: ['+ Coke Zero 330ml'], deal_id: null })])
    expect(view.individuals.lines[0].customisations).toEqual(['+ Coke Zero 330ml'])
  })

  it('carries the order-level note once', () => {
    const view = buildPackingView([item({ id: '1', deal_id: null })], { customerNotes: 'Leave at the gate' })
    expect(view.customerNotes).toBe('Leave at the gate')
  })

  it('falls back to one individual block for a legacy order with no deal metadata', () => {
    const view = buildPackingView([
      item({ id: '1', item_name: 'Chicken Meal' }),
      item({ id: '2', item_name: 'Chicken Meal' }),
      item({ id: '3', item_name: 'Fries' }),
    ])
    expect(view.packs).toHaveLength(0)
    expect(view.individuals.lines.map((l) => [l.name, l.quantity])).toEqual([
      ['Chicken Meal', 2],
      ['Fries', 1],
    ])
  })

  it('handles an empty order without throwing', () => {
    expect(buildPackingView([])).toMatchObject({ packs: [], customerNotes: null })
    expect(buildPackingView([]).individuals.lines).toEqual([])
  })

  it('keeps a free reward line in individuals at zero', () => {
    const view = buildPackingView([item({ id: '1', item_name: 'Free Fries', unit_price: 0 })])
    expect(view.individuals.lines[0]).toMatchObject({ name: 'Free Fries', lineTotal: 0 })
  })

  it('prices a pack at the menu prices of its children, not the deal price', () => {
    const view = buildPackingView([
      item({ id: '1', unit_price: 4.5, deal_id: 'd1' }),
      item({ id: '2', unit_price: 2.5, deal_id: 'd1' }),
    ])
    expect(view.packs[0].linesValue).toBe(7)
  })

  it('counts every unit in the pack, so chips can be portioned', () => {
    const view = buildPackingView([
      item({ id: '1', quantity: 8, deal_id: 'd1' }),
      item({ id: '2', item_name: 'Fries', quantity: 4, deal_id: 'd1' }),
    ])
    expect(view.packs[0].itemCount).toBe(12)
  })
})
