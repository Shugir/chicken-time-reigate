import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/marketing-settings-server', () => ({ getStoreBasics: async () => ({ contact_phone: null }) }))

import { buildOrderReceipt, type OrderReceipt, type ReceiptOrderRow, type ReceiptSources } from './email-receipt'
import { buildOrderConfirmedHtml, buildOrderConfirmedText } from '@/lib/email'
import type { TicketItem } from './ticket-model'

let nextId = 0
const row = (over: Partial<TicketItem>): TicketItem => ({
  id: `r${nextId++}`, item_name: 'Fries', quantity: 1, unit_price: 2.99, extras: [], removals: [], additions: [], notes: null, ...over,
})
const order = (over: Partial<ReceiptOrderRow>): ReceiptOrderRow => ({
  total_amount: 0, delivery_fee: 0, order_type: 'delivery', promo_code_used: null, discount_applied: 0,
  points_redeemed: 0, applied_deals: null, order_items: [], ...over,
})
const none: ReceiptSources = { vouchers: [], promo: null, reward: null }

/** What a customer adding up the email would get. */
const sumOf = (r: OrderReceipt) =>
  r.lines.reduce((s, l) => s + l.pence, 0) + (r.delivery?.pence ?? 0) + r.otherPence - r.discounts.reduce((s, d) => s + d.pence, 0)

const emails = (receipt: OrderReceipt) => {
  const data = { id: 'abc-123-def456', customer_name: 'Sam', total_amount: receipt.totalPence / 100, delivery_address: null, receipt }
  return { html: buildOrderConfirmedHtml(data, null), text: buildOrderConfirmedText(data, null) }
}

// Two Fiery Buckets at £21.50 each, one paid drink in every bucket, and loose items.
const mixed = order({
  total_amount: 45.48, delivery_fee: 2.5, discount_applied: 8, promo_code_used: '0000-0000-0018, 0000-0000-0026',
  applied_deals: [{ deal_id: 'fiery', name: 'Fiery Bucket', type: 'bundle', savings: 0, boxes: 2, paid: 43 }],
  order_items: [
    row({ item_name: '1x Chicken Strip ×8', quantity: 2, unit_price: 20, deal_id: 'fiery', deal_instance: 1, deal_unit_price: 21.5, spicy_level: 'Hot' }),
    row({ item_name: 'Large Fries', quantity: 2, unit_price: 5.5, deal_id: 'fiery', deal_instance: 1, extras: [{ name: 'Coke', price: 1.5, qty: 2 }], removals: ['Salt'] }),
    row({ item_name: 'Zinger Burger', quantity: 1, unit_price: 5.99, extras: [{ name: 'Cheese Slice', price: 0.5 }], notes: 'Cut in half' }),
    row({ quantity: 1, unit_price: 1.99 }),
  ],
})
const twoVouchers: ReceiptSources = {
  ...none,
  vouchers: [
    { code: '000000000018', title: '£5 OFF', pence: 500, delivery: false },
    { code: '000000000026', title: '£3 OFF <b>', pence: 300, delivery: false },
  ],
}

describe('buildOrderReceipt: items', () => {
  it('shows a deal as one priced row with its contents and upgrades underneath', () => {
    const { lines } = buildOrderReceipt(mixed, twoVouchers)
    expect(lines[0]).toEqual({
      quantity: 2, name: 'Fiery Bucket', pence: 4300, details: [],
      contents: [
        { quantity: 16, name: 'Chicken Strip', details: ['Hot'] },
        { quantity: 2, name: 'Large Fries', details: ['+ 2× Coke', 'NO SALT'] },
      ],
    })
  })

  it('gives each loose item its own priced row with its options and note', () => {
    const { lines } = buildOrderReceipt(mixed, twoVouchers)
    expect(lines.slice(1)).toEqual([
      { quantity: 1, name: 'Zinger Burger', pence: 599, details: ['+ Cheese Slice', 'Cut in half'], contents: [] },
      { quantity: 1, name: 'Fries', pence: 199, details: [], contents: [] },
    ])
  })
})

describe('buildOrderReceipt: money', () => {
  it('itemises each voucher and adds up to the total paid', () => {
    const receipt = buildOrderReceipt(mixed, twoVouchers)
    expect(receipt.subtotalPence).toBe(5098)
    expect(receipt.discounts).toEqual([
      { label: 'Voucher: £5 OFF (0000-0000-0018)', pence: 500 },
      { label: 'Voucher: £3 OFF <b> (0000-0000-0026)', pence: 300 },
    ])
    expect(receipt.delivery).toEqual({ label: 'Delivery fee', pence: 250 })
    expect(receipt.totalPence).toBe(4548)
    expect(sumOf(receipt)).toBe(4548)
  })

  it('shows the full delivery fee and the free delivery voucher that covered it', () => {
    const receipt = buildOrderReceipt(
      order({ total_amount: 10, order_items: [row({ unit_price: 10 })], promo_code_used: '0000-0000-0018' }),
      { ...none, vouchers: [{ code: '000000000018', title: 'Free delivery', pence: 250, delivery: true }] },
    )
    expect(receipt.delivery?.pence).toBe(250)
    expect(receipt.discounts).toEqual([{ label: 'Voucher: Free delivery (0000-0000-0018)', pence: 250 }])
    expect(sumOf(receipt)).toBe(1000)
  })

  it('splits a promo code from the flash deal saved with it', () => {
    const receipt = buildOrderReceipt(
      order({ total_amount: 13, discount_applied: 7, promo_code_used: 'SAVE25', order_items: [row({ unit_price: 20 })] }),
      { ...none, promo: { promo_type: 'VOUCHER', discount_type: 'percentage', discount_value: 25 } },
    )
    expect(receipt.discounts).toEqual([{ label: 'Promo code: SAVE25', pence: 500 }, { label: 'Flash deal', pence: 200 }])
    expect(sumOf(receipt)).toBe(1300)
  })

  it.each([
    ['a flash deal without a code', 'Flash deal', none, 'Flash deal'],
    ['a flash deal with a code', 'HAPPYHOUR', { ...none, promo: { promo_type: 'AUTO_APPLY', discount_type: 'flat', discount_value: 2 } }, 'Flash deal'],
    ['a promo code that has since been deleted', 'GONE', none, 'Promo code: GONE'],
    ['a voucher whose details could not be loaded', '0000-0000-0018', none, 'Voucher: 0000-0000-0018'],
  ])('names %s', (_name, promo_code_used, sources, label) => {
    const receipt = buildOrderReceipt(
      order({ total_amount: 8, discount_applied: 2, promo_code_used, order_items: [row({ unit_price: 10 })] }), sources,
    )
    expect(receipt.discounts).toEqual([{ label, pence: 200 }])
  })

  it('names the saving on loose items that made a deal', () => {
    const receipt = buildOrderReceipt(order({
      total_amount: 8, order_type: 'pickup', order_items: [row({ quantity: 2, unit_price: 5 })],
      applied_deals: [{ deal_id: 'd', name: 'Burger Pair', type: 'bogo', savings: 2 }],
    }), none)
    expect(receipt.discounts).toEqual([{ label: 'Deal saving: Burger Pair', pence: 200 }])
    expect(sumOf(receipt)).toBe(800)
  })

  it('shows a money-off loyalty reward, which the order row does not store', () => {
    const receipt = buildOrderReceipt(
      order({ total_amount: 9, order_type: 'pickup', points_redeemed: 100, order_items: [row({ unit_price: 10 })] }),
      { ...none, reward: { title: '£1.00 off', discount_type: 'flat' } },
    )
    expect(receipt.discounts).toEqual([{ label: 'Loyalty reward: £1.00 off', pence: 100 }])
  })

  it('credits a free delivery reward on the delivery line', () => {
    const receipt = buildOrderReceipt(
      order({ total_amount: 10, points_redeemed: 100, order_items: [row({ unit_price: 10 })] }),
      { ...none, reward: { title: 'Free delivery', discount_type: 'free_delivery' } },
    )
    expect(receipt.delivery).toEqual({ label: 'Delivery fee (loyalty reward)', pence: 0 })
    expect(receipt.discounts).toEqual([])
  })

  it('has no delivery line on a collection', () => {
    expect(buildOrderReceipt(order({ order_type: 'pickup', total_amount: 2.99, order_items: [row({})] }), none).delivery).toBeNull()
  })
})

describe('buildOrderReceipt: older orders', () => {
  const legacy = (over: Partial<ReceiptOrderRow>) => order({
    delivery_fee: null, order_items: [{ id: 'x', item_name: null, quantity: 1, unit_price: 5 }, { id: 'y', item_name: 'Wings', quantity: 2, unit_price: 2.5 }], ...over,
  })

  it('works out a delivery fee that was never stored', () => {
    const receipt = buildOrderReceipt(legacy({ total_amount: 12.5 }), none)
    expect(receipt.lines.map((l) => `${l.quantity}× ${l.name}`)).toEqual(['1× Item', '2× Wings'])
    expect(receipt.delivery?.pence).toBe(250)
    expect(sumOf(receipt)).toBe(1250)
  })

  it('does not call delivery free when the fee is unknown', () => {
    expect(buildOrderReceipt(legacy({ total_amount: 10 }), none).delivery).toBeNull()
  })

  it('still adds up when a deal has no saved name or price', () => {
    const receipt = buildOrderReceipt(legacy({ total_amount: 7, order_items: [row({ unit_price: 10, deal_id: 'gone' })] }), none)
    expect(receipt.lines[0]).toMatchObject({ quantity: 1, name: 'Deal', pence: 1000 })
    expect(receipt.discounts).toEqual([{ label: 'Deal saving', pence: 300 }])
    expect(sumOf(receipt)).toBe(700)
  })

  it('still adds up when the total is more than the saved items explain', () => {
    const receipt = buildOrderReceipt(order({ total_amount: 12, order_items: [row({ unit_price: 10 })] }), none)
    expect(receipt.otherPence).toBe(200)
    expect(sumOf(receipt)).toBe(1200)
  })

  it('renders both emails for an order with no items or metadata at all', () => {
    const { html, text } = emails(buildOrderReceipt({ total_amount: 12.5, order_items: null }, none))
    for (const body of [html, text]) {
      expect(body).toContain('£12.50')
      expect(body).toContain('Total Paid')
      expect(body).not.toMatch(/undefined|NaN|null|Food Subtotal/)
    }
  })
})

describe('the two emails', () => {
  it('plain text reads as a receipt', () => {
    const { text } = emails(buildOrderReceipt(mixed, twoVouchers))
    expect(text).toMatchInlineSnapshot(`
      "ORDER CONFIRMED - CHICKEN TIME REIGATE

      Hi Sam,

      Good news: the kitchen has confirmed your order and is getting it ready. Follow its live progress, from the kitchen to your door, on your tracking page.

      Track your order: https://newchickentime.com/track/abc-123-def456

      Order reference: #DEF456

      ------------------------------------------------
      2× Fiery Bucket                           £43.00
         16× Chicken Strip
            Hot
         2× Large Fries
            + 2× Coke
            NO SALT
      1× Zinger Burger                           £5.99
         + Cheese Slice
         Cut in half
      1× Fries                                   £1.99
      ------------------------------------------------
      Food Subtotal                             £50.98
      Voucher: £5 OFF (0000-0000-0018)          -£5.00
      Voucher: £3 OFF <b> (0000-0000-0026)      -£3.00
      Delivery fee                               £2.50
      Total Paid                                £45.48
      ------------------------------------------------

      Questions? Reply to this email.

      Chicken Time, Reigate, Surrey
      newchickentime.com"
    `)
  })

  it('HTML carries the same rows, escaped, with no doubled quantities', () => {
    const { html, text } = emails(buildOrderReceipt(mixed, twoVouchers))
    for (const part of ['2× Fiery Bucket', '16× Chicken Strip', '+ 2× Coke', '1× Zinger Burger', 'Food Subtotal', '£50.98', '-£5.00', '-£3.00', 'Delivery fee', '£2.50', 'Total Paid', '£45.48']) {
      expect(html).toContain(part)
      expect(text).toContain(part)
    }
    expect(html).toContain('£3 OFF &lt;b&gt;')
    for (const body of [html.replace(/<[^>]*>/g, '\n'), text]) expect(body).not.toMatch(/\d+x |[x×]\s?\d|undefined|NaN/)
  })

  it('a free item and a free delivery say Free; a collection never mentions the door', () => {
    const free = emails(buildOrderReceipt(order({ total_amount: 0, order_items: [row({ unit_price: 0, notes: 'Free reward item' })] }), none))
    expect(free.text).toMatch(/1× Fries\s+Free\n\s+Free reward item/)
    expect(free.text).toMatch(/Delivery fee\s+Free/)
    const pickup = emails(buildOrderReceipt(order({ total_amount: 2.99, order_type: 'pickup', order_items: [row({})] }), none))
    for (const body of [pickup.html, pickup.text]) expect(body).not.toMatch(/Delivery fee|to your door/)
  })
})
