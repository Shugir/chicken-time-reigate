import { describe, it, expect } from 'vitest'
import { kitchenSlip, receiptSlip, slipBytes, testSlip, type PrintableOrder } from './escpos'
import type { TicketItem } from './orders/ticket-model'

const baseOrder: PrintableOrder = {
  id: 'abcdef123456',
  created_at: '2026-09-21T12:30:00Z',
  order_type: 'delivery',
  customer_name: 'Sam',
  customer_phone: '07000000000',
  total_amount: 20,
}

const custom: TicketItem = {
  id: 'zinger',
  item_name: 'Zinger Burger',
  quantity: 2,
  unit_price: 10,
  spicy_level: 'Hot',
  removals: ['Lettuce'],
  additions: ['Extra cheese'],
  extras: [
    { name: 'Coke', price: 1.5, qty: 2 },
    { name: 'Mayo', price: 0.5 },
  ],
  notes: null,
}

const render = (items: TicketItem[], extra: Partial<PrintableOrder> = {}) =>
  receiptSlip({ ...baseOrder, order_items: items, ...extra }, { driverName: 'Dave' })

describe('receiptSlip', () => {
  // The slip now prints from the same model as the HTML receipts, so a line shows the
  // customisations a cook has to act on rather than one row per unit.
  it('prints the spicy level, removals and additions', () => {
    const text = render([custom])
    expect(text).toContain('Hot')
    expect(text).toContain('*** NO LETTUCE')
    expect(text).toContain('+ Extra cheese')
  })

  it('prints extras with their quantity', () => {
    const text = render([custom])
    // Two Cokes read as one "+ Coke x2" chip, not two lines.
    expect(text).toContain('+ Coke x2')
    expect(text).toContain('+ Mayo')
  })

  it('uses unit_price x quantity for the line total and subtotal', () => {
    const text = render([custom])
    const line = text.split('\n').find((l) => l.includes('2x Zinger Burger'))!
    expect(line.endsWith('\xa320.00')).toBe(true)
    expect(text).toMatch(/Subtotal\s+\xa320\.00/)
  })

  it('still prints a legacy item with no spicy_level, additions or qty', () => {
    const legacy: TicketItem = {
      id: 'wings',
      item_name: 'Wings',
      quantity: 1,
      unit_price: 6,
      removals: ['Skin'],
      extras: [{ name: 'BBQ dip', price: 0.75 }],
      notes: null,
    }
    const text = render([legacy], { total_amount: 6 })
    expect(text).toContain('1x Wings')
    expect(text).toContain('*** NO SKIN')
    expect(text).toContain('+ BBQ dip')
    expect(text).not.toContain('Spicy')
  })

  it('handles an item with none of the modifier fields at all', () => {
    const bare: TicketItem = { id: 'x', item_name: null, quantity: 3, unit_price: 2 }
    const text = render([bare], { total_amount: 6, order_type: 'pickup' })
    expect(text).toContain('3x Item')
    expect(text).toContain('*** COLLECTION ***')
  })

  it('handles null modifier columns from the database', () => {
    const nulls: TicketItem = { id: 'f', item_name: 'Fries', quantity: 1, unit_price: 3, spicy_level: null, removals: null, additions: null, extras: null, notes: null }
    expect(() => render([nulls], { total_amount: 3 })).not.toThrow()
  })

  // The real dispatch failure: a legacy order printed 29 "1x ..." rows at "£6.98 each".
  it('merges identical legacy rows instead of printing one line per unit', () => {
    const rows: TicketItem[] = Array.from({ length: 29 }, (_, i) => ({
      id: `m${i}`, item_name: 'Chicken Meal', quantity: 1, unit_price: 6.98, extras: [], removals: [], notes: null,
    }))
    const text = render(rows, { total_amount: 202.42 })

    expect(text).toContain('29x Chicken Meal')
    expect(text.match(/1x Chicken Meal/g)).toBeNull()
    expect((text.match(/Chicken Meal/g) ?? []).length).toBe(1)
  })

  it('prints each deal box with its contents and saving', () => {
    const rows: TicketItem[] = [
      ...Array.from({ length: 7 }, (_, i) => ({ id: `a${i}`, item_name: 'Chicken Meal', quantity: 1, unit_price: 6.98, extras: [], removals: [], notes: null, deal_id: 'variety', deal_instance: 1, deal_unit_price: 34.99 })),
      { id: 'a7', item_name: 'Chicken Meal', quantity: 1, unit_price: 6.98, extras: [], removals: ['Peri peri rice'], notes: null, deal_id: 'variety', deal_instance: 1 },
    ]
    const text = render(rows, {
      total_amount: 34.99,
      order_type: 'pickup',
      applied_deals: [{ deal_id: 'variety', name: 'Variety Buckets 8pcs', type: 'bundle', savings: 25.87 }],
    })

    expect(text).toContain('[DEAL PACKS]')
    expect(text).toContain('VARIETY BUCKETS 8PCS')
    expect(text).toContain('7x Chicken Meal')
    expect(text).toContain('*** NO PERI PERI RICE')
    // 8 x 6.98 = 55.84 of contents against the 34.99 box.
    expect(text).toContain('Deal saving')
    expect(text).toContain('20.85')
  })
})

describe('receiptSlip charges', () => {
  it('prints the delivery fee that was paid and the discount beside it', () => {
    const text = render([{ ...custom, extras: [], additions: [], removals: [] }], { total_amount: 18, delivery_fee: 3 })
    expect(text).toMatch(/Delivery +£3\.00/)
    expect(text).toMatch(/Discount +-£5\.00/)
  })
})

describe('receiptSlip store details', () => {
  const print = (store?: Parameters<typeof receiptSlip>[1]) =>
    receiptSlip({ ...baseOrder, order_items: [] }, store)

  it('prints the real store phone, and no placeholder or phone line when blank', () => {
    expect(print({ phone: '01737 555123' })).toContain('01737 555123\nnewchickentime.com')
    const blank = print({ phone: '  ' })
    expect(blank).not.toContain('01737 000 000')
    expect(blank).toContain('\x00newchickentime.com') // straight after the size reset: no empty line
    expect(print()).not.toContain('01737 000 000')
  })

  it('prints VAT lines only when VAT display is on', () => {
    const on = print({ vat: { rate: 20, number: 'GB 123 456 789' } })
    expect(on).toContain('Includes VAT (20%)')
    expect(on).toContain('VAT No: GB 123 456 789')
    expect(print({ vat: null })).not.toMatch(/VAT/)
  })
})

/** What lands on the paper: the slip without its ESC/POS commands. */
const paper = (slip: string) => slip
  .replace(/\x1b[@]/g, '')
  .replace(/\x1b[taEd][\s\S]/g, '')
  .replace(/\x1d![\s\S]/g, '')
  .replace(/\x1dVA[\s\S]/g, '')

describe('slips on the TM-m30II', () => {
  const long: TicketItem = {
    ...custom,
    item_name: 'Extra Large Family Sharing Chicken Bucket With Everything On It',
    notes: 'please cut every single piece in half and keep the sauces in a separate bag',
  }
  const order: PrintableOrder = {
    ...baseOrder,
    order_items: [long, { ...custom, id: 'b', deal_id: 'd', deal_instance: 1, deal_unit_price: 9 }],
    applied_deals: [{ deal_id: 'd', name: 'A Deal With A Remarkably Long Name For One Box', type: 'bundle', savings: 1 }],
    delivery_address: '1 A Very Long Road Name Indeed, Some Village Near Reigate, Surrey',
    delivery_postcode: 'RH2 9AE',
    customer_notes: 'ring the bell twice, then wait by the side gate next to the garage',
  }

  it('selects the WPC1252 table, where byte A3 is a pound sign', () => {
    expect(receiptSlip(order).startsWith('\x1b@\x1bt\x10')).toBe(true)
    expect(kitchenSlip(order).startsWith('\x1b@\x1bt\x10')).toBe(true)
    expect([...slipBytes('\xa3')]).toEqual([0xa3])
  })

  it.each([48, 35] as const)('keeps every line within %i characters', (width) => {
    for (const slip of [receiptSlip(order, { width }), kitchenSlip(order, { width }), testSlip(width)]) {
      for (const line of paper(slip).split('\n')) expect(line.length, line).toBeLessThanOrEqual(width)
    }
  })

  it('prints the kitchen ticket with boxes, removals, notes and the total', () => {
    const text = paper(kitchenSlip(order))
    expect(text).toContain('KITCHEN TICKET')
    expect(text).toContain('#123456')
    expect(text).toContain('[DEAL]')
    expect(text).toContain('[INDIVIDUAL ITEMS]')
    expect(text).toContain('*** NO LETTUCE')
    expect(text).toContain('!! CUSTOMER NOTE: RING THE BELL')
    expect(text).toMatch(/TOTAL +\xa320\.00/)
  })

  it('never lets text typed by a customer reach the printer as a command', () => {
    const slip = kitchenSlip({ ...order, customer_name: 'A\x1bp\x00B\x10\x14', customer_notes: 'one\ntwo' })
    expect(slip).not.toContain('\x1bp')
    expect(slip).not.toContain('\x10\x14')
    expect(slip).toContain('ONE TWO')
  })

  it('swaps characters the printer has no glyph for', () => {
    expect(paper(kitchenSlip({ ...order, customer_name: 'O\u2019Neil \u2013 Zo\u00eb \ud83c\udf57' }))).toContain("O'Neil - Zo\u00eb ?")
  })
})
