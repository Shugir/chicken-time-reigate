import { describe, it, expect } from 'vitest'
import { pinnedCartDiscount, matchDeals, type Deal, type MenuItemLite } from './deal-engine'

const menu = new Map<string, MenuItemLite>([
  ['meal', { id: 'meal', price: 6.98, category: 'Chicken', is_available: true }],
  ['wing', { id: 'wing', price: 2.79, category: 'Chicken', is_available: true }],
  ['fries', { id: 'fries', price: 2.5, category: 'Sides', is_available: true }],
  ['cola', { id: 'cola', price: 3.49, category: 'Drinks', is_available: true }],
  ['wrap', { id: 'wrap', price: 7.49, category: 'Wraps', is_available: true }],
])

const r2 = (n: number) => Math.round(n * 100) / 100

// The bundled deal the family cart's wings happen to complete on their own.
const wingDeal: Deal = {
  id: 'wings', type: 'bundle', name: '16 WINGS', is_active: true,
  config: { price_type: 'fixed', price: 39.99, groups: [{ label: 'Wings', min_qty: 16, max_qty: 16, item_ids: ['wing'] }] },
}

describe('pinnedCartDiscount', () => {
  // The reported bug: a four-line cart of deal boxes was charged a SECOND set of deals
  // the engine found inside it, turning an £85 cart into a £114.57 bill.
  it('charges only the deal lines the cart named', () => {
    const cart = [
      ...Array.from({ length: 8 }, () => ({ menu_item_id: 'meal', quantity: 1 })),
      ...Array.from({ length: 16 }, () => ({ menu_item_id: 'wing', quantity: 1 })),
      { menu_item_id: 'fries', quantity: 4 },
      { menu_item_id: 'cola', quantity: 1 },
      { menu_item_id: 'wrap', quantity: 1 },
    ]
    const boxUnits = [
      ...Array.from({ length: 8 }, () => 'meal'),
      ...Array.from({ length: 8 }, () => 'wing'),
      'fries', 'cola',
    ]
    const worth = 8 * 6.98 + 8 * 2.79 + 2.5 + 3.49

    expect(pinnedCartDiscount(cart, [{ item_ids: boxUnits, price: 34.99 }, null], menu)).toBe(r2(worth - 34.99))
  })

  it('never lets the greedy matcher add a second deal on top', () => {
    const cart = Array.from({ length: 16 }, () => ({ menu_item_id: 'wing', quantity: 1 }))
    const greedy = matchDeals(cart, [wingDeal], menu).totalDiscount
    // The box actually sold at 44.64 (16 x 2.79): no further discount is due.
    const pinned = pinnedCartDiscount(cart, [{ item_ids: cart.map(() => 'wing'), price: 44.64 }], menu)

    expect(greedy).toBeGreaterThan(0)   // the engine would sell 16 wings for 39.99
    expect(pinned).toBe(0)              // but these wings are already sold inside a box
  })

  it('falls back to the matcher when the cart names no deal at all', () => {
    const cart = [{ menu_item_id: 'wrap', quantity: 2 }]
    expect(pinnedCartDiscount(cart, [], menu)).toBe(matchDeals(cart, [], menu).totalDiscount)
  })

  it('prices each box from the units it actually holds', () => {
    // The rows handed in are collapsed (one row of 7 meals), so pricing from them would
    // undercount. The pins carry the real per-box breakdown and are what get charged.
    const rows = [{ menu_item_id: 'meal', quantity: 7 }, { menu_item_id: 'fries', quantity: 1 }]
    const pins = [{ item_ids: [...Array.from({ length: 7 }, () => 'meal'), 'fries'], price: 20 }]
    expect(pinnedCartDiscount(rows, pins, menu)).toBe(Math.round((7 * 6.98 + 2.5 - 20) * 100) / 100)
  })

  it('never discounts below zero when a box cost more than its contents', () => {
    // One wrap sold at £9 against £7.49 of contents is a loss, not a negative discount.
    expect(pinnedCartDiscount([{ menu_item_id: 'wrap', quantity: 1 }], [{ item_ids: ['wrap'], price: 9 }], menu)).toBe(0)
  })

  it('splits a line across two boxes by pinning each box separately', () => {
    const cart = [{ menu_item_id: 'wrap', quantity: 2 }]
    const two = pinnedCartDiscount(cart, [
      { item_ids: ['wrap'], price: 6 },
      { item_ids: ['wrap'], price: 6 },
    ], menu)
    expect(two).toBe(r2(2 * 7.49 - 12))
  })
})

describe('pinnedCartDiscount — capped by the server-side deal', () => {
  // 2 wings + fries for £5 (worth 8.08, saving 3.08)
  const box: Deal = {
    id: 'box', type: 'bundle', name: 'Wing Box', is_active: true,
    config: { price_type: 'fixed', price: 5, groups: [
      { label: 'Wings', min_qty: 2, max_qty: 2, item_ids: ['wing'] },
      { label: 'Side', min_qty: 1, max_qty: 1, item_ids: ['fries'] },
    ] },
  }
  const oneBox = ['wing', 'wing', 'fries']

  it('an honest single box is unchanged', () => {
    const cart = [{ menu_item_id: 'wing', quantity: 2 }, { menu_item_id: 'fries', quantity: 1 }]
    expect(pinnedCartDiscount(cart, [{ item_ids: oneBox, price: 5, deal: box }], menu)).toBe(3.08)
  })

  it('a line of two identical boxes is charged two box prices, not one', () => {
    // The route pins a whole cart line with ONE box's price; uncapped that took £11.16 off £16.16
    const cart = [{ menu_item_id: 'wing', quantity: 4 }, { menu_item_id: 'fries', quantity: 2 }]
    const pin = { item_ids: [...oneBox, ...oneBox], price: 5 }
    expect(pinnedCartDiscount(cart, [pin], menu)).toBe(11.16)
    expect(pinnedCartDiscount(cart, [{ ...pin, deal: box }], menu)).toBe(6.16) // 16.16 - 2 × £5
  })

  it('a tampered £0 box price cannot buy more than the deal’s own saving', () => {
    const cart = [{ menu_item_id: 'wing', quantity: 2 }, { menu_item_id: 'fries', quantity: 1 }]
    expect(pinnedCartDiscount(cart, [{ item_ids: oneBox, price: 0, deal: box }], menu)).toBe(3.08)
  })
})
