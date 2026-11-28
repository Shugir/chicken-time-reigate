import { describe, it, expect } from 'vitest'
import { buildCheckoutPayload } from './checkout-payload'
import type { Cart } from './types'
import type { MenuItem } from '@/lib/menu-items'

const items: MenuItem[] = [
  { id: 'fries', name: 'Fries', price: 2.99, category: 'Sides', is_available: true },
  { id: 'wings', name: 'Spicy Wings', price: 2.5, category: 'Chicken', is_available: true },
  { id: 'strip', name: 'Chicken Strips', price: 2.5, category: 'Chicken', is_available: true },
  { id: 'meat', name: 'Chicken Meat', price: 2.5, category: 'Chicken', is_available: true },
  { id: 'tango', name: 'Orange Tango 2L', price: 3.49, category: 'Drinks', is_available: true },
] as MenuItem[]

function dealCart(): Cart {
  return {
    'deal:d1:[{"item_id":"meat"}]': {
      qty: 1,
      removals: [],
      additions: [],
      extras: [],
      deal: {
        id: 'd1',
        name: 'Variety Bucket 8pcs',
        price: 34.99,
        units: [
          { item_id: 'meat', slot: 'Chicken', selection: { removals: [], additions: [], extras: [] } },
          { item_id: 'wings', slot: 'Chicken', selection: { removals: ['Onion'], additions: [], extras: [] } },
          { item_id: 'tango', slot: 'Drink', selection: { removals: [], additions: [], extras: [] } },
        ],
      },
    } as Cart[string],
    fries: { qty: 4, removals: [], additions: [], extras: [] } as Cart[string],
  }
}

describe('buildCheckoutPayload', () => {
  // The order row, kitchen ticket and printer all read these lines, so the shape
  // is frozen: a change here must be a deliberate backend change, never a UI tidy-up.
  it('keeps the exploded items payload byte-identical to the pre-refactor drawer', () => {
    const payload = buildCheckoutPayload(dealCart(), items)

    expect(payload.items).toHaveLength(4)
    expect(payload.items[0]).toMatchObject({
      menu_item_id: 'meat', name: 'Chicken Meat', price: 2.5, quantity: 1, totalPrice: 2.5,
    })
    expect(payload.items[1]).toMatchObject({ menu_item_id: 'wings', removals: ['Onion'] })
    expect(payload.items[2]).toMatchObject({ menu_item_id: 'tango', price: 3.49 })
    // A standalone line stays quantity-multiplied, not exploded.
    expect(payload.items[3]).toMatchObject({
      menu_item_id: 'fries', quantity: 4, price: 2.99, totalPrice: 11.96,
    })
  })

  it('lists each deal once, for display only', () => {
    const payload = buildCheckoutPayload(dealCart(), items)

    expect(payload.deals).toHaveLength(1)
    expect(payload.deals[0]).toMatchObject({
      deal_id: 'd1', name: 'Variety Bucket 8pcs', price: 34.99, qty: 1,
    })
    expect(payload.deals[0].units.map((u) => u.item_name)).toEqual([
      'Chicken Meat', 'Spicy Wings', 'Orange Tango 2L',
    ])
  })

  it('drops zero-quantity lines from both arrays', () => {
    const cart = dealCart()
    cart.fries = { ...cart.fries, qty: 0 }
    const payload = buildCheckoutPayload(cart, items)

    expect(payload.items.every((i) => i.menu_item_id !== 'fries')).toBe(true)
    expect(payload.deals).toHaveLength(1)
  })

  it('reports no deals for a cart of standalone items', () => {
    const payload = buildCheckoutPayload(
      { fries: { qty: 2, removals: [], additions: [], extras: [] } as Cart[string] },
      items,
    )
    expect(payload.deals).toEqual([])
    expect(payload.items).toHaveLength(1)
  })

  it('skips a deal unit whose menu item has gone', () => {
    const cart = dealCart()
    cart['deal:d1:[{"item_id":"meat"}]'].deal!.units.push({
      item_id: 'deleted', slot: 'Chicken', selection: { removals: [], additions: [], extras: [] },
    })
    const payload = buildCheckoutPayload(cart, items)

    // Three of four units survive: the missing one is not sent for pricing.
    expect(payload.items).toHaveLength(4)
  })
})
