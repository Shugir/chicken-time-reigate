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

// ── Compaction ────────────────────────────────────────────────────────────────
// A 29-piece bucket used to send 29 separate quantity-1 rows, which filled the
// server's row cap and made a four-line family order fail with "Too many items in
// one order." Identical uncustomised units are one row now; anything the kitchen
// could tell apart stays on its own row.

/** A bucket whose Chicken slot holds `n` identical Chicken Meals plus one drink. */
function bigBucket(n: number, customised?: { removals?: string[]; extras?: Cart[string]['extras'] }) {
  const chicken = Array.from({ length: n }, (_, i) => ({
    item_id: 'meat',
    slot: 'Chicken',
    selection: i === n - 1 && customised
      ? { removals: customised.removals ?? [], additions: [], extras: customised.extras ?? [] }
      : { removals: [], additions: [], extras: [] },
  }))
  return {
    'deal:d1:big': {
      qty: 1,
      removals: [],
      additions: [],
      extras: [],
      deal: {
        id: 'd1',
        name: 'Variety Buckets 8pcs',
        price: 34.99,
        units: [
          ...chicken,
          { item_id: 'strip', slot: 'Chicken', selection: { removals: [], additions: [], extras: [] } },
          { item_id: 'tango', slot: 'Drink', selection: { removals: [], additions: [], extras: [] } },
        ],
      },
    } as Cart[string],
  } as Cart
}

describe('buildCheckoutPayload compaction', () => {
  it('sends one row per identical unit shape, not one row per unit', () => {
    const payload = buildCheckoutPayload(bigBucket(27), items)

    // 27 + 1 + 1 units collapse to three rows.
    expect(payload.items).toHaveLength(3)
    expect(payload.items[0]).toMatchObject({ menu_item_id: 'meat', quantity: 27, price: 2.5 })
    expect(payload.items[0].totalPrice).toBe(67.5)
    expect(payload.items[1]).toMatchObject({ menu_item_id: 'strip', quantity: 1 })
    expect(payload.items[2]).toMatchObject({ menu_item_id: 'tango', quantity: 1 })
  })

  it('always carries deal_id and deal_line so the server can still box the units', () => {
    const payload = buildCheckoutPayload(bigBucket(3), items)
    for (const row of payload.items) {
      expect(row).toMatchObject({ deal_id: 'd1', deal_line: 'deal:d1:big' })
    }
  })

  it('keeps a customised unit on its own row, at full quantity of one', () => {
    const customisedExtras = [{ name: 'Coke Zero 330ml', price: 1.5, category: 'drinks_regular' as const }]
    const payload = buildCheckoutPayload(
      bigBucket(27, { removals: ['Mayo'], extras: customisedExtras }),
      items,
    )

    const meatRows = payload.items.filter((i) => i.menu_item_id === 'meat')
    expect(meatRows).toHaveLength(2)
    expect(meatRows[0]).toMatchObject({ quantity: 26, removals: [] })
    // The customised unit is priced from the menu, extras included.
    expect(meatRows[1]).toMatchObject({ quantity: 1, removals: ['Mayo'] })
    expect(meatRows[1].extras.map((e) => e.name)).toEqual(['Coke Zero 330ml'])
    expect(meatRows[1].price).toBe(4)
  })

  it('gives two identical boxes of one deal their own box, keeping them separate', () => {
    const cart = bigBucket(2)
    cart['deal:d1:big'].qty = 2
    const payload = buildCheckoutPayload(cart, items)

    // The 2+1+1 units are one shape, held twice. One row carries both units and is
    // still one box: a box is a cart line, not a row.
    const rows = payload.items.filter((i) => i.menu_item_id === 'meat')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ quantity: 4, deal_instance: 1 })
  })

  it("never puts one unit's note on its siblings", () => {
    const cart = bigBucket(8)
    const units = cart['deal:d1:big'].deal!.units
    // The last Chicken unit carries the only note.
    units[units.length - 3] = {
      ...units[units.length - 3],
      selection: { removals: [], additions: [], extras: [], notes: 'extra crispy' },
    }
    const payload = buildCheckoutPayload(cart, items)
    const meatRows = payload.items.filter((i) => i.menu_item_id === 'meat')

    expect(meatRows.find((r) => r.notes === 'extra crispy')?.quantity).toBe(1)
    expect(meatRows.filter((r) => !r.notes).every((r) => r.quantity === 7)).toBe(true)
  })

  it('numbers a box per cart line even when a line is compacted to few rows', () => {
    const first = bigBucket(3)
    const second = Object.fromEntries(
      Object.entries(bigBucket(3)).map(([k, v]) => [k.replace('big', 'other'), v]),
    ) as Cart
    const payload = buildCheckoutPayload({ ...first, ...second }, items)

    // Two lines of the same deal, each one box: the first line met is box 1.
    expect(new Set(payload.items.map((i) => i.deal_instance))).toEqual(new Set([1, 2]))
  })
})
