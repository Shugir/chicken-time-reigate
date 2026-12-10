import { describe, it, expect } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { REPORT_FOOTER, ReportA4, ReportThermal } from './ReportPrint'
import { generateReportBuffer } from '@/lib/printer'
import type { ReportDoc } from '@/lib/reports/doc'

const doc: ReportDoc = {
  id: 'day_end', title: 'Day End Report (Z-Report)',
  kpis: [{ label: 'Orders', value: 3, kind: 'int' }, { label: 'Net sales', value: 4250, kind: 'money', strong: true }],
  sections: [{
    id: 'drivers', title: 'Drivers', columns: [{ key: 'name', label: 'Driver', kind: 'text' }, { key: 'fees', label: 'Fees', kind: 'money' }],
    rows: [{ name: 'Dee', fees: 500 }], total: { name: 'Total', fees: 500 }, thermal: ['name', 'fees'],
  }],
  notes: ['A note'],
}
const store = { name: 'Chicken Time', address: '12 Real Road, Reigate', phone: '01737 123456', vatNumber: 'GB123456789', vatRate: 20 }
const meta = { rangeLabel: '1 Dec 2026', generatedAt: '01 Dec 2026, 23:59', preparedBy: 'manager@x', from: '2026-12-01', to: '2026-12-01' }

describe('A4 report sheet', () => {
  const html = renderToStaticMarkup(createElement(ReportA4, { doc, store, meta }))
  it('one sheet, hidden on screen, printed through the A4 class', () => {
    expect(html.match(/class="report-a4/g)).toHaveLength(1)
    expect(html).toContain('hidden print:block')
    expect(html).not.toContain('receipt-print')
  })
  it('formal header: store, address, phone, VAT reg, title, period, generated, prepared by', () => {
    for (const s of ['Chicken Time', '12 Real Road, Reigate', 'Tel: 01737 123456', 'VAT Reg No: GB123456789', 'Day End Report (Z-Report)', 'Period: 1 Dec 2026', 'Generated: 01 Dec 2026, 23:59', 'Prepared by: manager@x']) {
      expect(html).toContain(s)
    }
  })
  it('bordered tables with a repeating thead, right-aligned money, total row and footer', () => {
    expect(html).toContain('<thead><tr><th>Driver</th><th class="num">Fees</th></tr></thead>')
    expect(html).toContain('<td class="num">£5.00</td>')
    expect(html).toContain('class="ra4-total"')
    expect(html).toContain(REPORT_FOOTER.replace('&', '&amp;'))
  })
  it('no VAT or phone lines when the store has none', () => {
    const bare = renderToStaticMarkup(createElement(ReportA4, { doc, store: { ...store, phone: null, vatNumber: null }, meta }))
    expect(bare).not.toContain('VAT Reg')
    expect(bare).not.toContain('Tel:')
  })
})

describe('80mm summary slip', () => {
  const html = renderToStaticMarkup(createElement(ReportThermal, { doc, store, meta }))
  it('uses the receipt slip class so it prints on the roll through the portal', () => {
    expect(html.match(/class="receipt-print/g)).toHaveLength(1)
    expect(html).toContain('DAY END REPORT (Z-REPORT)')
    expect(html).toContain('<span>Dee</span><span>£5.00</span>')
  })
})

describe('ESC/POS summary', () => {
  it('prints header, KPIs and thermal sections in latin1 within 48 columns', () => {
    const text = generateReportBuffer(doc, store, meta).toString('latin1')
    expect(text).toContain('DAY END REPORT (Z-REPORT)')
    expect(text).toContain('VAT No: GB123456789')
    expect(text).toMatch(/Net sales\s+\xa342\.50/)
    for (const line of text.replace(/\x1b[Ead][\x00-\x03]|\x1b@|\x1dVA\x03/g, '').split('\n')) expect(line.length).toBeLessThanOrEqual(48)
  })
})

describe('single-copy printing wiring', () => {
  const hub = readFileSync(join(process.cwd(), 'components', 'admin', 'reports', 'ReportsHub.tsx'), 'utf8')
  const css = readFileSync(join(process.cwd(), 'app', 'globals.css'), 'utf8')
  it('the hub prints one report inside PrintPortal and never calls window.print itself', () => {
    expect(hub.match(/<PrintPortal>/g)).toHaveLength(1)
    expect(hub).toContain('usePrintOnce')
    expect(hub).not.toContain('window.print')
  })
  it('A4 uses a named page with 12mm margins, repeating headers and no fixed positioning', () => {
    expect(css).toMatch(/@page a4\s*\{\s*size: A4 portrait;\s*margin: 12mm;/)
    expect(css).toMatch(/\.report-a4 thead \{ display: table-header-group; \}/)
    const a4 = css.slice(css.indexOf('.report-a4 {'), css.indexOf('@page a4'))
    expect(a4).not.toMatch(/position:\s*fixed/)
  })
})
