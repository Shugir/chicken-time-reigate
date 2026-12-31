import { describe, it, expect } from 'vitest'
import { BOM, csvCell, formatCell, reportCsv, type ReportDoc } from './doc'

const doc: ReportDoc = {
  id: 'sales', title: 'Sales & HMRC VAT Report',
  kpis: [{ label: 'Net sales', value: 123456, kind: 'money' }, { label: 'Refunds', value: -500, kind: 'money' }, { label: 'Orders', value: 12, kind: 'int' }],
  sections: [{
    id: 'items', title: 'Top items', columns: [{ key: 'item', label: 'Item', kind: 'text' }, { key: 'value', label: 'Value', kind: 'money' }],
    rows: [{ item: 'Wings, 6 "hot"', value: 1050 }, { item: '=cmd()', value: -99 }], total: { item: 'Total', value: 951 },
  }],
  notes: ['Note line'],
}
const store = { name: 'New Chicken Time', address: '1 Test St', phone: null, vatNumber: 'GB123456789', vatRate: 20 }
const meta = { rangeLabel: '1 Dec 2026 – 31 Dec 2026', generatedAt: '10 Dec 2026, 09:00', preparedBy: 'm@x', from: '2026-12-01', to: '2026-12-31' }

describe('CSV', () => {
  const csv = reportCsv(doc, store, meta)
  const lines = csv.slice(1).split('\r\n')

  it('starts with a UTF-8 BOM so Excel shows £ correctly', () => {
    expect(csv.startsWith(BOM)).toBe(true)
    expect(csv.charCodeAt(0)).toBe(0xfeff)
    expect(new TextEncoder().encode(csv).slice(0, 3)).toEqual(new Uint8Array([0xef, 0xbb, 0xbf]))
    expect(csv).toContain('Net sales (£),1234.56')
  })
  it('carries the header block, VAT number and section tables', () => {
    expect(lines.slice(0, 5)).toEqual(['New Chicken Time', 'Sales & HMRC VAT Report', 'Period: 1 Dec 2026 – 31 Dec 2026', '"Generated: 10 Dec 2026, 09:00 by m@x"', 'VAT reg: GB123456789'])
    expect(lines).toContain('Item,Value (£)')
    expect(lines).toContain('Total,9.51')
  })
  it('RFC 4180 quoting; formulas neutralised but negative amounts left as numbers', () => {
    expect(lines).toContain('"Wings, 6 ""hot""",10.50')
    expect(lines).toContain("'=cmd(),-0.99")
    expect(lines).toContain('Refunds (£),-5.00')
    expect(csvCell('line1\nline2')).toBe('"line1\nline2"')
    expect(csvCell(null)).toBe('')
  })
})

describe('formatCell', () => {
  it('formats each kind', () => {
    expect(formatCell(123456, 'money')).toBe('£1,234.56')
    expect(formatCell(-500, 'money')).toBe('-£5.00')
    expect(formatCell(12.345, 'pct')).toBe('12.3%')
    expect(formatCell(31.6, 'minutes')).toBe('32 min')
    expect(formatCell(0.2, 'minutes')).toBe('<1 min')
    expect(formatCell(null, 'money')).toBe('—')
    expect(formatCell(-0, 'money')).toBe('£0.00')
    expect(csvCell(-0, 'money')).toBe('0.00')
  })
})
