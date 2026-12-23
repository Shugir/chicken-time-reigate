import { describe, it, expect } from 'vitest'
import { buildPackingView } from './packing-view'
import { buildTicket, orderTicket, type TicketItem, receiptCharges } from './ticket-model'

const item = (over: Partial<TicketItem> & { id: string }): TicketItem => ({
  item_name: 'Chicken Meal',
  quantity: 1,
  unit_price: 6.98,
  extras: [],
  removals: [],
  notes: null,
  ...over,
})

// The legacy order #A47E27: 43 rows, none of them carrying a deal, of which one
// Chicken Meal is customised with a drink and one burger with cheese.
const legacy: TicketItem[] = [
  ...Array.from({ length: 7 }, (_, i) => item({ id: `m${i}` })),
  item({ id: 'coke', extras: [{ name: 'Coke Zero 330ml', price: 1.5, category: 'drinks_regular' }] }),
  ...Array.from({ length: 8 }, (_, i) => item({ id: `s${i}`, item_name: 'Chicken Strips', unit_price: 2.5 })),
  ...Array.from({ length: 16 }, (_, i) => item({ id: `w${i}`, item_name: 'Spicy Wings', unit_price: 2.5 })),
  ...Array.from({ length: 6 }, (_, i) => item({ id: `f${i}`, item_name: 'Fries', unit_price: 2.99 })),
  ...Array.from({ length: 2 }, (_, i) => item({ id: `p${i}`, item_name: 'Pepsi Max 2l', unit_price: 2.99 })),
  item({ id: 'bbq', item_name: 'BBQ Fillet Burger', unit_price: 6.49, extras: [{ name: 'Cheese Slice', price: 0.5, category: 'add_ons' }] }),
  ...Array.from({ length: 2 }, (_, i) => item({ id: `cf${i}`, item_name: 'Chicken Fillet Burger', unit_price: 5.99 })),
]

describe('buildTicket — legacy orders', () => {
  // The dispatch receipt printed 29 ungrouped "1x ..." lines at "£6.98 each". Identical
  // rows collapse; a row the customer customised keeps its own line.
  it('collapses identical uncustomised rows and keeps customised lines apart', () => {
    const ticket = buildTicket(legacy)

    const lines = ticket.individuals.lines
    expect(lines).toHaveLength(8)
    expect(lines.find((l) => l.name === 'Chicken Meal' && l.customisations.length === 0)?.quantity).toBe(7)
    expect(lines.find((l) => l.name === 'Chicken Meal' && l.customisations.length > 0)).toMatchObject({
      name: 'Chicken Meal', quantity: 1, customisations: ['+ Coke Zero 330ml'],
    })
    expect(lines.find((l) => l.name === 'Chicken Strips')?.quantity).toBe(8)
    expect(lines.find((l) => l.name === 'Spicy Wings')?.quantity).toBe(16)
    expect(lines.find((l) => l.name === 'BBQ Fillet Burger')).toMatchObject({
      quantity: 1, customisations: ['+ Cheese Slice'],
    })
  })

  it('never invents a deal block for an order that has no deal rows', () => {
    expect(buildTicket(legacy).packs).toEqual([])
  })

  it('keeps money on the same rule as the packing view', () => {
    const ticket = buildTicket(legacy)
    const view = buildPackingView(legacy)
    expect(ticket.individuals.linesValue).toBe(view.individuals.linesValue)
    expect(ticket.individuals.itemCount).toBe(view.individuals.itemCount)
  })
})

describe('buildTicket — deal orders', () => {
  const dealRows: TicketItem[] = [
    // One Variety Bucket: 7 plain Chicken Meals and one with a drink taken out.
    ...Array.from({ length: 7 }, (_, i) => item({ id: `d${i}`, deal_id: 'variety', deal_instance: 1 })),
    item({ id: 'd7', deal_id: 'variety', deal_instance: 1, removals: ['Peri peri rice'] }),
    item({ id: 'fries', item_name: 'Fries', unit_price: 2.99 }),
  ]

  it('prints one deal block with the child split by customisation', () => {
    const ticket = buildTicket(dealRows)

    expect(ticket.packs).toHaveLength(1)
    expect(ticket.packs[0].lines).toHaveLength(2)
    expect(ticket.packs[0].lines[0]).toMatchObject({ name: 'Chicken Meal', quantity: 7, removals: [] })
    expect(ticket.packs[0].lines[1]).toMatchObject({ name: 'Chicken Meal', quantity: 1, removals: ['NO PERI PERI RICE'] })
    expect(ticket.individuals.lines).toHaveLength(1)
  })

  it('names each deal from the order so the receipt reads as "1x Variety Buckets 8pcs"', () => {
    const ticket = buildTicket(dealRows, {
      dealNames: { variety: 'Variety Buckets 8pcs' },
      // What the box cost, as the cart recorded it at checkout.
      dealPrices: { variety: 34.99 },
    })
    expect(ticket.packs[0]).toMatchObject({ name: 'Variety Buckets 8pcs' })
    // 8 Chicken Meals at 6.98 = 55.84 of contents against a 34.99 box.
    expect(ticket.packs[0].saving).toBe(20.85)
  })

  it('prints no saving when the order never recorded what the box cost', () => {
    // A legacy order has no stored price, so inventing one would be a lie on a receipt.
    const ticket = buildTicket(dealRows, {
      appliedDeals: [{ deal_id: 'variety', name: 'SPECIAL BUCKET 8PCS', type: 'bundle', savings: 86.26 }],
    })
    expect(ticket.packs[0].saving).toBe(0)
    expect(ticket.saving).toBe(0)
  })

  it("splits a deal's paid price across its boxes so the receipt totals add up", () => {
    // Two boxes of one deal, priced at 20 each: 3 + 2 Chicken Meals of 6.98.
    const twoBoxes: TicketItem[] = [
      ...Array.from({ length: 3 }, (_, i) => item({ id: `a${i}`, deal_id: 'variety', deal_instance: 1 })),
      ...Array.from({ length: 2 }, (_, i) => item({ id: `b${i}`, deal_id: 'variety', deal_instance: 2 })),
    ]
    const ticket = buildTicket(twoBoxes, { dealPrices: { variety: 20 } })
    expect(ticket.packs).toHaveLength(2)
    // Each box: 3 and 2 meals x 6.98 against 40 paid for the pair, so 20 each.
    expect(ticket.saving).toBeGreaterThan(0)
    expect(ticket.packs.every((p) => Number.isFinite(p.saving) && p.saving >= 0)).toBe(true)
  })

  it('takes each pack at what it sold for, when the order recorded it', () => {
    const rows: TicketItem[] = [
      item({ id: 'a', quantity: 4, unit_price: 14, deal_id: 'variety', deal_instance: 1, deal_unit_price: 20 }),
      item({ id: 'b', quantity: 1, unit_price: 30, deal_id: 'variety', deal_instance: 2, deal_unit_price: 25 }),
    ]
    const sold = { deal_id: 'variety', name: 'V', type: 'bundle', savings: 0 }
    const ticket = buildTicket(rows, { dealPrices: { variety: 20 }, appliedDeals: [{ ...sold, boxes: 2, paid: 40 }, { ...sold, boxes: 1, paid: 25 }] })
    // 56 of contents for two boxes at 20, then 30 of contents for one at 25.
    expect(ticket.packs.map((p) => p.saving)).toEqual([16, 5])
  })

  it('carries the order-level note once, not on every line', () => {
    expect(buildTicket(legacy, { customerNotes: 'ring the bell' }).customerNotes).toBe('ring the bell')
  })
})

describe('orderTicket: what the kitchen and dispatch boards show', () => {
  const rows = [
    item({ id: 'a', quantity: 2, item_name: 'Family Bucket', deal_id: 'feast', deal_instance: 1, removals: ['Salt'], notes: 'well done' }),
    item({ id: 'b', item_name: 'Wings', deal_id: 'wings', deal_instance: 1 }),
  ]
  const line = { type: 'bundle', savings: 0 }

  it('names each deal from the order and counts the boxes it was sold as', () => {
    const { packs } = orderTicket({
      order_items: rows,
      applied_deals: [
        { ...line, deal_id: 'feast', name: 'Family Feast Deal', boxes: 2, paid: 40 },
        { ...line, deal_id: 'wings', name: 'Wing Box', boxes: 1, paid: 5 },
      ],
    })
    expect(packs.map((p) => `${p.quantity}x ${p.name}`)).toEqual(['2x Family Feast Deal', '1x Wing Box'])
    expect(packs[0].lines[0]).toMatchObject({ name: 'Family Bucket', quantity: 2, removals: ['NO SALT'], notes: 'well done' })
  })

  it('falls back to a plain "1x Deal" when an older order saved no name', () => {
    for (const applied_deals of [undefined, null, [], [{ ...line, deal_id: 'feast', name: ' ' }]]) {
      const { packs } = orderTicket({ order_items: rows, applied_deals })
      expect(packs.map((p) => `${p.quantity}x ${p.name}`)).toEqual(['1x Deal', '1x Deal'])
    }
  })
})

describe('receiptCharges', () => {
  it('shows the fee that was charged and leaves the rest as a discount', () => {
    // 20 of food, a 5 voucher, 3 delivery.
    expect(receiptCharges({ itemsTotal: 20, total: 18, deliveryFee: 3, pickup: false })).toEqual({ delivery: 3, discount: 5 })
  })
  it('shows a waived fee as zero', () => {
    expect(receiptCharges({ itemsTotal: 20, total: 20, deliveryFee: 0, pickup: false })).toEqual({ delivery: 0, discount: 0 })
  })
  it('works the fee out for an old order that never stored it', () => {
    expect(receiptCharges({ itemsTotal: 20, total: 23, deliveryFee: null, pickup: false })).toEqual({ delivery: 3, discount: 0 })
    expect(receiptCharges({ itemsTotal: 20, total: 18, deliveryFee: undefined, pickup: false })).toEqual({ delivery: 0, discount: 0 })
  })
  it('never charges delivery on a collection', () => {
    expect(receiptCharges({ itemsTotal: 20, total: 15, deliveryFee: null, pickup: true })).toEqual({ delivery: 0, discount: 5 })
  })
})
