import { describe, it, expect } from 'vitest'
import { cartPricing, cartLinePrice, cartTotal, looseDeals } from './totals'
import type { Deal } from '@/lib/deal-engine'
import type { Cart, CartEntry } from './types'
import type { MenuItem } from '@/lib/menu-items'

const freeCounts = { add_ons: 0, drinks_regular: 0, drinks_large: 0, dips: 0, sides: 0, fries_regular: 0, fries_large: 0, other_extras: 0, extra_ingredients: 0 }

const menuItem = (over: Record<string, unknown>): MenuItem =>
  ({
    name: over.id,
    category: 'Mains',
    is_available: true,
    modifiers: { spicyLevels: [], freeCounts },
    ...over,
  }) as unknown as MenuItem

// burrito 7.49 (one priced extra), fries 6.00, coleslaw 8.00.
const menu: MenuItem[] = [
  menuItem({ id: 'burrito', price: 7.49, modifiers: { spicyLevels: [], add_ons: [{ name: 'Cheese Slice', price: 0.5 }], freeCounts } }),
  menuItem({ id: 'fries', price: 6 }),
  menuItem({ id: 'coleslaw', price: 8 }),
]

const plainEntry = (qty: number): CartEntry => ({ qty, removals: [], additions: [], extras: [] })

const unit = (item_id: string) => ({ item_id, slot: item_id, selection: { removals: [], additions: [], extras: [] } })

// A three-unit deal: 7.49 + 6.00 + 8.00 of menu prices (21.49) sold for 20.49,
// so it saves 1.00 — and the drawer must show exactly that, never subtract it twice.
const dealUnits = [unit('burrito'), unit('fries'), unit('coleslaw')]
const dealEntry = (qty: number): CartEntry => ({
  ...plainEntry(qty),
  deal: { id: 'd1', name: 'FIERY BUCKET', price: 20.49, units: dealUnits },
})

describe('cartLinePrice', () => {
  it('prices a standalone item at unit price times quantity', () => {
    expect(cartLinePrice('burrito', plainEntry(1), menu)).toBe(7.49)
    expect(cartLinePrice('burrito', plainEntry(3), menu)).toBe(22.47)
  })

  it('includes priced extras in the line total', () => {
    const entry: CartEntry = { ...plainEntry(2), extras: [{ category: 'add_ons', name: 'Cheese Slice', price: 0.5, qty: 1 }] }
    expect(cartLinePrice('burrito', entry, menu)).toBe(15.98)
  })

  it('prices a deal line at its deal price times quantity, not its units', () => {
    expect(cartLinePrice('deal:d1:x', dealEntry(2), menu)).toBe(40.98)
  })

  it('is zero for an item that is no longer on the menu, never NaN', () => {
    expect(cartLinePrice('gone', plainEntry(1), menu)).toBe(0)
  })
})

describe('cartPricing', () => {
  it('shows items value, saving and total for a deal-only cart', () => {
    expect(cartPricing({ 'deal:d1:x': dealEntry(1) }, menu, 1)).toEqual({ itemsValue: 21.49, saving: 1, total: 20.49 })
  })

  it('never double-subtracts: a standalone item plus a deal adds up to what /checkout charges', () => {
    // 1x Burritos Wrap (7.49) + 1x FIERY BUCKET (20.49) = 27.98, saving 1.00.
    const cart: Cart = { burrito: plainEntry(1), 'deal:d1:x': dealEntry(1) }
    expect(cartPricing(cart, menu, 1)).toEqual({ itemsValue: 28.98, saving: 1, total: 27.98 })
  })

  it('adds a standalone item on top of the deal subtotal, untouched by the saving', () => {
    const cart: Cart = { 'deal:d1:x': dealEntry(1), fries: plainEntry(2) }
    expect(cartPricing(cart, menu, 1).total).toBe(32.49)
  })

  it('counts priced extras in a mixed cart', () => {
    const cart: Cart = {
      burrito: { ...plainEntry(1), extras: [{ category: 'add_ons', name: 'Cheese Slice', price: 0.5, qty: 1 }] },
      'deal:d1:x': dealEntry(1),
    }
    expect(cartPricing(cart, menu, 1).total).toBe(28.48)
  })

  it('clamps a saving larger than the items value, so the total can never go negative', () => {
    expect(cartPricing({ burrito: plainEntry(1) }, menu, 500)).toEqual({ itemsValue: 7.49, saving: 0, total: 7.49 })
  })

  it('clamps a tampered quote to what the deal actually saved', () => {
    // The cart is worth 27.98 but the deal only saves 1.00, so a quote of 50 cannot be shown.
    const cart: Cart = { burrito: plainEntry(1), 'deal:d1:x': dealEntry(1) }
    expect(cartPricing(cart, menu, 50).saving).toBe(1)
  })

  it('never reports a negative saving', () => {
    expect(cartPricing({ 'deal:d1:x': dealEntry(1) }, menu, -5).saving).toBe(0)
  })

  it('is all zeros for an empty cart', () => {
    expect(cartPricing({}, menu, 0)).toEqual({ itemsValue: 0, saving: 0, total: 0 })
  })

  it('leaves total equal to cartTotal, so the drawer and the checkout agree', () => {
    const cart: Cart = { burrito: plainEntry(1), 'deal:d1:x': dealEntry(1) }
    expect(cartPricing(cart, menu, 1).total).toBe(cartTotal(cart, menu))
  })

  it('derives the items value by adding the saving back to the total', () => {
    const p = cartPricing({ 'deal:d1:x': dealEntry(1) }, menu, 1)
    expect(p.total + p.saving).toBe(p.itemsValue)
  })
})

describe('deals completed by loose items', () => {
  const bogo: Deal = {
    id: 'b1', type: 'bogo', name: 'BOGO Fries', is_active: true,
    config: { buy: { item_ids: ['fries'], qty: 1 }, get: { item_ids: ['fries'], qty: 1, discount: 'free' } },
  }

  it('come off the total, named, as checkout charges them', () => {
    const cart: Cart = { fries: plainEntry(2), coleslaw: plainEntry(1) }
    expect(looseDeals(cart, menu, [bogo])).toMatchObject({ applied: [{ name: 'BOGO Fries', savings: 6 }], totalDiscount: 6 })
    expect(cartTotal(cart, menu, [bogo])).toBe(14)
  })

  it('count the same item across lines with different options, but not its paid extras', () => {
    const cheesy: CartEntry = { ...plainEntry(1), extras: [{ category: 'add_ons', name: 'Cheese Slice', price: 0.5, qty: 1 }] }
    const deal = { ...bogo, config: { buy: { item_ids: ['burrito'], qty: 1 }, get: { item_ids: ['burrito'], qty: 1, discount: 'free' } } }
    expect(cartTotal({ burrito: plainEntry(1), 'burrito#cheese': cheesy }, menu, [deal])).toBe(7.99)
  })

  it('are not looked for once the cart holds a deal box, or when nothing completes one', () => {
    expect(cartTotal({ fries: plainEntry(2), 'deal:d1:x': dealEntry(1) }, menu, [bogo])).toBe(32.49)
    expect(cartTotal({ fries: plainEntry(1) }, menu, [bogo])).toBe(6)
    expect(cartTotal({ fries: plainEntry(2) }, menu, [])).toBe(12)
  })
})
