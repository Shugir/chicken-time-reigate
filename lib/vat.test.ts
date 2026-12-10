import { describe, it, expect } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { cleanVatNumber, formatVatRate, includedVatPence, vatBreakdown, vatBreakdownGbp, vatDisplay } from './vat'
import { VatReceiptLines } from '@/components/VatReceiptLines'
import { CustomerReceipt } from '@/components/CustomerReceipt'

describe('includedVatPence: VAT inside a VAT-inclusive total', () => {
  it('20%: £12.00 holds £2.00, £10 holds £1.67', () => {
    expect(includedVatPence(1200, 20)).toBe(200)
    expect(includedVatPence(1000, 20)).toBe(167) // 166.67
  })
  it('0% and nothing to tax are 0', () => {
    expect(includedVatPence(1000, 0)).toBe(0)
    expect(includedVatPence(0, 20)).toBe(0)
    expect(includedVatPence(-100, 20)).toBe(0)
  })
  it('rounds half up on exact halves and handles fractional rates', () => {
    expect(includedVatPence(3, 20)).toBe(1)      // 0.5 → 1
    expect(includedVatPence(2049, 20)).toBe(342) // 341.5 → 342
    expect(includedVatPence(1000, 12.5)).toBe(111) // 111.11
    expect(includedVatPence(1000, 5)).toBe(48)   // 47.62
  })
  it('net + VAT always equals the gross: nothing added on top', () => {
    for (const gross of [1, 99, 1234, 2049, 99999]) {
      const b = vatBreakdown({ rate: 20, number: null }, gross)!
      expect(b.netPence + b.vatPence).toBe(gross)
    }
  })
})

describe('vatDisplay: the strict toggle', () => {
  it('off hides everything, including a set VAT number', () => {
    expect(vatDisplay({ show_vat: false, vat_rate: 20, vat_number: 'GB 123' })).toBeNull()
    expect(vatDisplay(null)).toBeNull()
    expect(vatBreakdown(null, 1200)).toBeNull()
  })
  it('on reads the rate (Postgres numeric string) and a trimmed number', () => {
    expect(vatDisplay({ show_vat: true, vat_rate: '20.00', vat_number: '  GB 123 456 789 ' })).toEqual({ rate: 20, number: 'GB 123 456 789' })
    expect(vatDisplay({ show_vat: true, vat_rate: 20, vat_number: '   ' })).toEqual({ rate: 20, number: null })
  })
  it('a broken rate hides the line rather than printing nonsense', () => {
    expect(vatDisplay({ show_vat: true, vat_rate: 'abc' })).toBeNull()
  })
  it('labels: rate without trailing zeros; number line only when set', () => {
    expect(formatVatRate(12.5)).toBe('12.5')
    expect(vatBreakdownGbp({ rate: 20, number: 'GB 1' }, '12.00')).toEqual({ label: 'Includes VAT (20%)', vatPence: 200, netPence: 1000, numberLine: 'VAT No: GB 1' })
    expect(vatBreakdownGbp({ rate: 20, number: null }, 12)!.numberLine).toBeNull()
  })
  it('cleanVatNumber trims and collapses spaces', () => {
    expect(cleanVatNumber('  GB  123   456 ')).toBe('GB 123 456')
  })
})

describe('rendering', () => {
  const order = {
    id: 'abcdef123456', created_at: '2026-12-10T12:30:00Z', order_type: 'delivery',
    customer_name: 'Sam', customer_phone: null, delivery_address: '1 High St', delivery_postcode: 'RH2',
    customer_notes: null, total_amount: 24, order_items: [],
  }
  it('order receipt shows the VAT line, net and VAT number when on', () => {
    const html = renderToStaticMarkup(createElement(CustomerReceipt, { order, vat: { rate: 20, number: 'GB 123 456 789' } }))
    expect(html).toContain('Includes VAT (20%)')
    expect(html).toContain('£4.00')
    expect(html).toContain('Net (ex VAT)')
    expect(html).toContain('£20.00')
    expect(html).toContain('VAT No: GB 123 456 789')
  })
  it('order receipt has no VAT anything when off', () => {
    const html = renderToStaticMarkup(createElement(CustomerReceipt, { order, vat: null }))
    expect(html).not.toMatch(/VAT/)
  })
  it('storefront line (cart, checkout, track) is a single subtle line, no net', () => {
    const html = renderToStaticMarkup(createElement(VatReceiptLines, { vat: { rate: 20, number: null }, grossPence: 1200, tone: 'muted', showNet: false }))
    expect(html).toContain('Includes VAT (20%)')
    expect(html).toContain('£2.00')
    expect(html).not.toContain('Net')
    expect(renderToStaticMarkup(createElement(VatReceiptLines, { vat: null, grossPence: 1200 }))).toBe('')
  })
})
