import { describe, it, expect } from 'vitest'
import { cartPins } from './cart-pins'
import type { Cart } from './types'

const unit = (id: string) => ({ item_id: id, slot: id, selection: { removals: [], additions: [], extras: [] } })

describe('cartPins', () => {
  it('pins one box per unit of every deal line, at the price the box was built at', () => {
    const cart = {
      'deal:d1:[a,b]': {
        qty: 2, removals: [], additions: [], extras: [],
        deal: { id: 'd1', name: 'Bucket', price: 34.99, units: [unit('a'), unit('b')] },
      },
    } as unknown as Cart

    expect(cartPins(cart)).toEqual([
      { item_ids: ['a', 'b'], price: 34.99 },
      { item_ids: ['a', 'b'], price: 34.99 },
    ])
  })

  it('pins nothing for a cart of loose items, so the server prices it the old way', () => {
    const cart = { wrap: { qty: 2, removals: [], additions: [], extras: [] } } as Cart
    expect(cartPins(cart)).toEqual([])
  })

  it('ignores lines emptied out of the cart', () => {
    const cart = {
      'deal:d1:[a]': {
        qty: 0, removals: [], additions: [], extras: [],
        deal: { id: 'd1', name: 'Bucket', price: 10, units: [unit('a')] },
      },
    } as unknown as Cart
    expect(cartPins(cart)).toEqual([])
  })
})
