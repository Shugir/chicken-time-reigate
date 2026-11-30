import { describe, it, expect } from 'vitest'
import { priceCartLines, type PricingMenuRow } from './checkout-pricing'
import { lineUnitPrice, type MenuItem } from './menu-items'

/**
 * A deal is exploded into one payload line per unit at menu price. When a unit carries
 * extras or a priced spice level, that line's own price must include them — the server
 * recomputes `base + spicy + extras` and rejects anything else as "Prices have changed".
 */
describe('deal units with customisations survive /api/checkout validation', () => {
  const row: PricingMenuRow & { modifier_free_counts?: Record<string, number> | null } = {
    id: 'meal', name: 'Chicken Meal', price: 4.5,
    spicy_levels: [{ name: 'Hot', price: 0.5 }, { name: 'Mild', price: 0 }],
    add_ons: [{ name: 'Bacon', price: 1.5 }],
    dips: [{ name: 'Mayo', price: 0.3 }],
    modifier_free_counts: null,
  }
  const menu = new Map<string, PricingMenuRow>([['meal', row]])

  // The shape the cart really holds, mirroring lineUnitPrice's inputs.
  const asMenuItem = {
    price: 4.5,
    modifiers: { spicyLevels: row.spicy_levels, extras: row.add_ons, dips: row.dips, removals: [], additions: [], freeCounts: null },
  } as unknown as MenuItem

  const selection = {
    spicy_level: 'Hot',
    extras: [{ name: 'Bacon', price: 1.5, category: 'add_ons' }, { name: 'Mayo', price: 0.3, category: 'dips' }],
    removals: [],
    additions: [],
  }

  it('the cart and the server agree on a customised unit price', () => {
    const clientUnit = lineUnitPrice(asMenuItem, selection as never)
    const payloadLine = {
      menu_item_id: 'meal', name: 'Chicken Meal',
      price: clientUnit, quantity: 1, totalPrice: clientUnit,
      spicy_level: selection.spicy_level, extras: selection.extras,
      removals: [], additions: [],
    }

    const r = priceCartLines([payloadLine], menu)
    expect(r).toEqual({ ok: true, lines: [expect.objectContaining({ price: clientUnit, totalPrice: clientUnit })], subtotal: clientUnit })
  })

  it('a bare menu price on a customised unit is still rejected (tamper protection intact)', () => {
    const r = priceCartLines([{
      menu_item_id: 'meal', name: 'Chicken Meal',
      price: 4.5, quantity: 1, totalPrice: 4.5,
      spicy_level: 'Hot', extras: selection.extras,
      removals: [], additions: [],
    }], menu)

    expect(r).toMatchObject({ ok: false })
    if (!r.ok) expect(r.error).toContain('Prices have changed')
  })

  it('an under-priced unit is rejected', () => {
    const r = priceCartLines([{
      menu_item_id: 'meal', name: 'Chicken Meal',
      price: 1, quantity: 1, totalPrice: 1,
      spicy_level: 'Hot', extras: [], removals: [], additions: [],
    }], menu)

    expect(r).toMatchObject({ ok: false })
  })
})
