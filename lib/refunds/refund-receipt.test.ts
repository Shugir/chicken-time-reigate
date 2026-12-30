import { describe, it, expect } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { buildRefundReceipt, londonDateTime, type ReceiptRefundRow } from './refund-receipt'
import { RefundReceiptSlip } from '@/components/admin/refunds/RefundReceipt'
import { refundSlip } from '@/lib/escpos'

const order = {
  id: 'aaaaaaaa-0000-0000-0000-000000e470a1', short_ref: 'E470A1',
  customer_name: 'Sam Smith', customer_email: 'sam@x.com', customer_phone: '07700 900000',
  total_amount: '24.50',
  order_items: [{ id: 'i1', item_name: 'Zinger Box' }, { id: 'i2', item_name: 'Fries' }],
}
const store = { store_address: '1 High St, Reigate', contact_phone: '01737 000000', show_vat: true, vat_rate: 20, vat_number: 'GB 123 456 789' }
const refund = (over: Partial<ReceiptRefundRow> = {}): ReceiptRefundRow => ({
  id: 'r2', amount_pence: 500, refund_type: 'items', status: 'succeeded',
  refunded_items_json: [{ order_item_id: 'i2', quantity: 2 }],
  reason: 'Missing item', note: '  bag torn ', issued_by_email: 'manager@shop.com',
  stripe_refund_id: 're_123', created_at: '2026-12-10T14:05:00Z', ...over,
})

describe('buildRefundReceipt', () => {
  it('itemises a by-items refund and totals it against the order', () => {
    const r = buildRefundReceipt({
      refund: refund(), order, store,
      siblings: [
        { id: 'r1', amount_pence: 300, status: 'succeeded', created_at: '2026-12-10T13:00:00Z' },
        { id: 'r2', amount_pence: 500, status: 'succeeded', created_at: '2026-12-10T14:05:00Z' },
      ],
    })
    expect(r).toMatchObject({
      orderRef: '#E470A1', stripeRefundId: 're_123', typeLabel: 'By Items',
      items: [{ name: 'Fries', quantity: 2 }], reason: 'Missing item', note: 'bag torn',
      originalPence: 2450, refundedNowPence: 500, refundedToDatePence: 800, netPence: 1650,
      customerName: 'Sam Smith', customerContact: '07700 900000', issuedBy: 'manager@shop.com',
      storeAddress: '1 High St, Reigate', storePhone: '01737 000000',
      vat: { label: 'Includes VAT (20%)', vatPence: 83, numberLine: 'VAT No: GB 123 456 789' },
    })
  })

  it('a reprint shows the totals as they stood then: later and failed refunds are left out', () => {
    const r = buildRefundReceipt({
      refund: refund({ id: 'r1', amount_pence: 300, created_at: '2026-12-10T13:00:00Z' }), order, store,
      siblings: [
        { id: 'r1', amount_pence: 300, status: 'succeeded', created_at: '2026-12-10T13:00:00Z' },
        { id: 'r9', amount_pence: 999, status: 'failed', created_at: '2026-12-10T12:00:00Z' },
        { id: 'r2', amount_pence: 500, status: 'succeeded', created_at: '2026-12-10T14:05:00Z' },
      ],
    })
    expect(r.refundedToDatePence).toBe(300)
    expect(r.netPence).toBe(2150)
  })

  it('labels every type; only By Items lists lines; no VAT line when VAT is hidden', () => {
    const labels = (['full', 'items', 'delivery', 'custom'] as const).map((t) =>
      buildRefundReceipt({ refund: refund({ refund_type: t }), order, siblings: [], store: { ...store, show_vat: false } }))
    expect(labels.map((l) => l.typeLabel)).toEqual(['Full', 'By Items', 'Delivery Fee', 'Custom Amount'])
    expect(labels.map((l) => l.items.length)).toEqual([0, 1, 0, 0])
    expect(labels[0].vat).toBeNull()
    expect(labels[0].refundedToDatePence).toBe(500) // this refund counts even if siblings omit it
  })

  it('net balance never goes negative', () => {
    const r = buildRefundReceipt({ refund: refund({ amount_pence: 9999 }), order, siblings: [], store: null })
    expect(r.netPence).toBe(0)
    expect(r.storeAddress).toBeNull()
  })
})

describe('londonDateTime', () => {
  it('prints UK time: BST in summer, GMT in winter', () => {
    expect(londonDateTime('2026-07-01T13:05:00Z')).toBe('1 Jul 2026, 14:05')
    expect(londonDateTime('2026-12-10T14:05:00Z')).toBe('10 Dec 2026, 14:05')
  })
})

describe('RefundReceiptSlip', () => {
  const data = buildRefundReceipt({ refund: refund(), order, siblings: [], store })
  it('renders every required field', () => {
    const html = renderToStaticMarkup(createElement(RefundReceiptSlip, { data, print: true }))
    for (const text of ['REFUND RECEIPT', '#E470A1', 're_123', 'Sam Smith', 'By Items', '2x', 'Fries',
      'Missing item', 'bag torn', '£24.50', 'REFUNDED NOW', '£5.00', 'Net balance', 'manager@shop.com',
      'Manager / Customer Copy', 'Includes VAT (20%)', '£0.83', 'VAT No: GB 123 456 789', '10 Dec 2026, 14:05']) {
      expect(html).toContain(text)
    }
  })
  it('is exactly one print copy', () => {
    const html = renderToStaticMarkup(createElement(RefundReceiptSlip, { data, print: true }))
    expect(html.match(/receipt-print/g)).toHaveLength(1)
    expect(renderToStaticMarkup(createElement(RefundReceiptSlip, { data }))).not.toContain('receipt-print')
  })
})

describe('refundSlip (Epson)', () => {
  const data = buildRefundReceipt({ refund: refund({ note: 'bag torn\x1b@' }), order, siblings: [], store })
  it.each([48, 35] as const)('prints every field of the browser slip within %i columns', (width) => {
    const text = refundSlip(data, { width })
    for (const field of ['REFUND RECEIPT', '#E470A1', 're_123', 'Sam Smith', '07700 900000', 'By Items', '2x Fries',
      'Missing item', 'Note: bag torn', '\xa324.50', '\xa30.83', 'VAT No: GB 123 456 789', '10 Dec 2026, 14:05',
      'manager@shop.com', 'Manager / Customer Copy']) {
      expect(text).toContain(field)
    }
    expect(text).toMatch(/REFUNDED NOW +\xa35\.00/)
    expect(text).toMatch(/Net balance +\xa319\.50/)
    expect(text.match(/\x1b@/g)).toHaveLength(1) // only the slip's own reset, never one typed in a note
    for (const line of text.replace(/\x1b[Eadt][\x00-\x10]|\x1b@|\x1d!.|\x1dVA\x03/g, '').split('\n')) expect(line.length).toBeLessThanOrEqual(width)
  })
})
