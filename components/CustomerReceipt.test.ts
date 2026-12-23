import { describe, it, expect } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { CustomerReceipt, type ReceiptOrder } from './CustomerReceipt'
import type { TicketItem } from '@/lib/orders/ticket-model'

const baseOrder = {
  id: 'abcdef123456',
  created_at: '2026-09-21T12:30:00Z',
  order_type: 'delivery',
  customer_name: 'Sam',
  customer_phone: '07000000000',
  delivery_address: '1 High St',
  delivery_postcode: 'rh2 0aa',
  customer_notes: null,
  total_amount: 20,
}

const render = (order_items: ReceiptOrder['order_items'], extra: Partial<ReceiptOrder> = {}) =>
  renderToStaticMarkup(createElement(CustomerReceipt, { order: { ...baseOrder, order_items, ...extra } }))

const item = (over: Partial<TicketItem> & { id: string }): TicketItem => ({
  item_name: 'Item', quantity: 1, unit_price: 5, extras: [], removals: [], notes: null, ...over,
})

describe('CustomerReceipt', () => {
  it('renders the spicy level, removals, additions and extras the cook must act on', () => {
    const html = render([item({
      id: 'i1', item_name: 'Zinger Burger', quantity: 2, unit_price: 10,
      spicy_level: 'Hot',
      removals: ['Lettuce'],
      additions: ['Extra cheese'],
      extras: [{ name: 'Coke', price: 1.5, qty: 2 }, { name: 'Mayo', price: 0.5 }],
    })])
    expect(html).toContain('Hot')
    expect(html).toContain('NO LETTUCE')
    expect(html).toContain('+ Extra cheese')
    // Two Cokes read as one chip with its quantity, not two lines.
    expect(html).toContain('+ Coke x2')
    expect(html).toContain('+ Mayo')
    expect(html).toContain('£20.00') // line total: unit_price x quantity
  })

  it('prints the removals before the additions', () => {
    const html = render([item({
      id: 'i1', item_name: 'Zinger Burger', unit_price: 10,
      removals: ['Lettuce'], additions: ['Extra cheese'],
      extras: [{ name: 'Coke', price: 1.5, qty: 2 }],
    })])
    const idx = ['NO LETTUCE', '+ Extra cheese', '+ Coke'].map((s) => html.indexOf(s))
    expect(idx.every((i) => i >= 0)).toBe(true)
    // Removals first, then everything the customer asked for.
    expect(idx[0]).toBeLessThan(idx[1])
    expect(idx[0]).toBeLessThan(idx[2])
  })

  it('renders a legacy item with no spicy level or extra quantity', () => {
    const html = render([item({
      id: 'i1', item_name: 'Wings', unit_price: 6,
      removals: ['Skin'], extras: [{ name: 'BBQ dip', price: 0.75 }],
    })], { total_amount: 6 })
    expect(html).toContain('1x Wings')
    expect(html).toContain('NO SKIN')
    expect(html).toContain('+ BBQ dip')
    expect(html).not.toContain('Hot')
  })

  it('tolerates null modifier columns', () => {
    const html = render([item({
      id: 'i1', item_name: 'Fries', unit_price: 3,
      spicy_level: null, additions: null,
      removals: null as unknown as string[], extras: null as unknown as [],
    })], { total_amount: 3 })
    expect(html).toContain('1x Fries')
  })

  // The reported bug: the dispatch receipt for #A47E27 printed 29 ungrouped "1x" rows at
  // "£6.98 each", and its deal saving was missing because the pack block only rendered
  // when applied_deals was present.
  it('groups a legacy order instead of printing one line per unit', () => {
    const rows: TicketItem[] = [
      ...Array.from({ length: 7 }, (_, i) => item({ id: `m${i}`, item_name: 'Chicken Meal', unit_price: 6.98 })),
      item({ id: 'coke', item_name: 'Chicken Meal', unit_price: 6.98, extras: [{ name: 'Coke Zero 330ml', price: 1.5, category: 'drinks_regular' }] }),
      ...Array.from({ length: 8 }, (_, i) => item({ id: `s${i}`, item_name: 'Chicken Strips', unit_price: 2.5 })),
      ...Array.from({ length: 16 }, (_, i) => item({ id: `w${i}`, item_name: 'Spicy Wings', unit_price: 2.5 })),
    ]
    const html = render(rows, {
      total_amount: 92.39,
      applied_deals: [{ deal_id: 'special', name: 'SPECIAL BUCKET 8PCS', type: 'bundle', savings: 86.26 }],
    })

    expect(html).toContain('7x Chicken Meal')   // the seven plain ones, merged
    expect(html).toContain('1x Chicken Meal')   // the customised one, kept apart
    expect(html).toContain('+ Coke Zero 330ml')
    expect(html).toContain('8x Chicken Strips')
    expect(html).toContain('16x Spicy Wings')
  })

  it('prints a deal box with its name, contents and saving', () => {
    const rows: TicketItem[] = [
      ...Array.from({ length: 3 }, (_, i) => item({ id: `a${i}`, item_name: 'Chicken Meal', unit_price: 6.98, deal_id: 'variety', deal_instance: 1 })),
      item({ id: 'a3', item_name: 'Chicken Meal', unit_price: 6.98, removals: ['Peri peri rice'], deal_id: 'variety', deal_instance: 1 }),
    ]
    const html = render(rows, {
      total_amount: 34.99,
      order_type: 'pickup',
      applied_deals: [{ deal_id: 'variety', name: 'VARIETY BUCKETS 8PCS', type: 'bundle', savings: 25.87 }],
    })

    expect(html).toContain('VARIETY BUCKETS 8PCS')
    expect(html).toContain('3x Chicken Meal')
    expect(html).toContain('1x Chicken Meal')
    expect(html).toContain('NO PERI PERI RICE')
  })

  it('prints the box saving from the price the order recorded', () => {
    const rows: TicketItem[] = Array.from({ length: 4 }, (_, i) => (
      item({ id: `a${i}`, item_name: 'Chicken Meal', unit_price: 6.98, deal_id: 'variety', deal_instance: 1, deal_unit_price: 20 })
    ))
    const html = render(rows, { total_amount: 20, order_type: 'pickup' })

    // 4 x 6.98 = 27.92 of contents against a 20 box.
    expect(html).toContain('Deal saving')
    expect(html).toContain('-£7.92')
  })

  it('adds up: subtotal less the saving, plus delivery, is the total charged', () => {
    const rows: TicketItem[] = Array.from({ length: 4 }, (_, i) => (
      item({ id: `a${i}`, item_name: 'Chicken Meal', unit_price: 6.98, deal_id: 'variety', deal_instance: 1, deal_unit_price: 20 })
    ))
    // Delivery order: 27.92 of contents, 7.92 saved, £3 delivery -> £23 charged.
    const html = render(rows, { total_amount: 23, order_type: 'delivery' })
    expect(html).toContain('£27.92')   // Subtotal: what the contents are worth
    expect(html).toContain('-£7.92')   // Deal saving
    expect(html).toContain('£20.00')   // Items total after the saving
    expect(html).toContain('£3.00')    // Delivery is the remainder, never negative
    expect(html).toContain('£23.00')   // TOTAL
  })

  it('prints no deal saving on a legacy order, rather than inventing one', () => {
    const rows: TicketItem[] = [
      ...Array.from({ length: 8 }, (_, i) => item({ id: `m${i}`, item_name: 'Chicken Meal', unit_price: 6.98, deal_id: 'old', deal_instance: 1 })),
    ]
    const html = render(rows, { total_amount: 34.99, order_type: 'pickup' })
    expect(html).toContain('8x Chicken Meal')
    expect(html).not.toContain('Deal saving')
  })
})

describe('CustomerReceipt charges', () => {
  it('prints the delivery fee that was paid and the discount beside it', () => {
    const html = render([item({ id: 'a', unit_price: 20 })], { total_amount: 18, delivery_fee: 3 })
    expect(html).toMatch(/Delivery<\/span><span>£3\.00/)
    expect(html).toMatch(/Discount<\/span><span>-£5\.00/)
  })
})

describe('CustomerReceipt header contact', () => {
  it('prints the store phone from settings, and no line or placeholder when blank', () => {
    const withPhone = renderToStaticMarkup(createElement(CustomerReceipt, { order: { ...baseOrder, order_items: [] }, phone: '01737 555123', vat: null }))
    expect(withPhone).toContain('01737 555123')
    for (const phone of ['', '   ', null]) {
      const html = renderToStaticMarkup(createElement(CustomerReceipt, { order: { ...baseOrder, order_items: [] }, phone, vat: null }))
      expect(html).not.toContain('01737 000 000')
      expect(html).toContain('<p class="font-black text-sm tracking-widest uppercase">Reigate</p><p class="text-xs">newchickentime.com</p>')
    }
  })
})
