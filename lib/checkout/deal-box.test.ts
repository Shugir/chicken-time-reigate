import { describe, expect, it } from 'vitest'
import type { Deal, MenuItemLite } from '@/lib/deal-engine'
import { priceDealLine } from './deal-box'

const menu = new Map<string, MenuItemLite>([['a', 5], ['b', 4], ['c', 3]].map(([id, price]) =>
  [id as string, { id: id as string, price: price as number, category: 'food', is_available: true }]))
const bundle = (groups: [number, number, string[]][], price = 6): Deal => ({
  id: 'd', type: 'bundle', name: 'Box', is_active: true,
  config: { price, groups: groups.map(([min_qty, max_qty, item_ids]) => ({ label: '', min_qty, max_qty, item_ids })) },
})
const row = (id: string, quantity: number, extra = 0) => ({ menu_item_id: id, quantity, totalPrice: (menu.get(id)!.price + extra) * quantity })

describe('priceDealLine', () => {
  it('prices one box and several from the deal, with extras on top', () => {
    const deal = bundle([[1, 1, ['a']], [1, 1, ['b']]])
    expect(priceDealLine(deal, [row('a', 1), row('b', 1)], menu, [])).toEqual({ price: 6, saving: 3, boxes: 1 })
    expect(priceDealLine(deal, [row('a', 3, 1.5), row('b', 3)], menu, [])).toEqual({ price: 7.5, saving: 9, boxes: 3 })
  })

  it('needs every item to have a slot of its own', () => {
    const deal = bundle([[1, 1, ['a', 'b']], [1, 1, ['a']]])
    // b only fits the first slot, so a has to take the second.
    expect(priceDealLine(deal, [row('a', 1), row('b', 1)], menu, [])).not.toBeNull()
    expect(priceDealLine(deal, [row('b', 2)], menu, [])).toBeNull()
    expect(priceDealLine(deal, [row('a', 1), row('b', 1), row('c', 1)], menu, [])).toBeNull()
    expect(priceDealLine(deal, [row('a', 2), row('b', 1)], menu, [])).toBeNull()
  })

  it('charges picks past the minimum in full, and uses the shown price to count boxes', () => {
    const deal = bundle([[2, 4, ['a']]], 7)
    expect(priceDealLine(deal, [row('a', 3)], menu, [])).toEqual({ price: 12, saving: 3, boxes: 1 })
    // Four could be one box of four or two of two: only a price one of them has is accepted.
    expect(priceDealLine(deal, [row('a', 4)], menu, [14])).toEqual({ price: 14, saving: 6, boxes: 1 })
    expect(priceDealLine(deal, [row('a', 4)], menu, [7])).toEqual({ price: 7, saving: 6, boxes: 2 })
    expect(priceDealLine(deal, [row('a', 4)], menu, [6])).toBeNull()
  })

  it('has no box for an order discount or a broken deal', () => {
    for (const over of [{ type: 'order_discount' as const }, { config: {} }]) {
      expect(priceDealLine({ ...bundle([[1, 1, ['a']]]), ...over }, [row('a', 1)], menu, [])).toBeNull()
    }
  })
})
