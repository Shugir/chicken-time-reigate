import { describe, it, expect } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { REPORT_FOOTER, ReportA4, ReportThermal } from './ReportPrint'
import { reportSlip } from '@/lib/escpos'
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
const store = { name: 'New Chicken Time', address: '12 Real Road, Reigate', phone: '01737 123456', vatNumber: 'GB123456789', vatRate: 20 }
const meta = { rangeLabel: '1 Dec 2026', generatedAt: '01 Dec 2026, 23:59', preparedBy: 'manager@x', from: '2026-12-01', to: '2026-12-01' }

describe('A4 report sheet', () => {
  const html = renderToStaticMarkup(createElement(ReportA4, { doc, store, meta }))
  it('one sheet, hidden on screen, printed through the A4 class', () => {
    expect(html.match(/class="report-a4/g)).toHaveLength(1)
    expect(html).toContain('hidden print:block')
    expect(html).not.toContain('receipt-print')
  })
  it('formal header: store, address, phone, VAT reg, title, period, generated, prepared by', () => {
    for (const s of ['New Chicken Time', '12 Real Road, Reigate', 'Tel: 01737 123456', 'VAT Reg No: GB123456789', 'Day End Report (Z-Report)', 'Period: 1 Dec 2026', 'Generated: 01 Dec 2026, 23:59', 'Prepared by: manager@x']) {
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
  it.each([48, 35] as const)('prints header, KPIs and thermal sections in latin1 within %i columns', (width) => {
    const text = reportSlip({ doc, store, meta: { ...meta, rangeLabel: '1 Dec 2026 \u2013 7 Dec 2026' } }, { width })
    expect(text).toContain('DAY END REPORT (Z-REPORT)')
    expect(text).toContain('1 Dec 2026 - 7 Dec 2026')
    expect(text).toContain('VAT No: GB123456789')
    expect(text).toMatch(/Net sales\s+\xa342\.50/)
    expect(text).toMatch(/Dee\s+\xa35\.00/)
    expect(text).toMatch(/Total\s+\xa35\.00/)
    expect(text).not.toMatch(/[^\x00-\xff]/)
    for (const line of text.replace(/\x1b[Eadt][\x00-\x10]|\x1b@|\x1dVA\x03/g, '').split('\n')) expect(line.length).toBeLessThanOrEqual(width)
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

describe('Report Builder sheet options', () => {
  const custom: ReportDoc = { ...doc, id: 'custom', kpis: [], subtitle: 'Quarter to date', signoff: 'Checked against bank' }
  it('landscape sheet class, subtitle, no empty summary, sign-off box', () => {
    const html = renderToStaticMarkup(createElement(ReportA4, { doc: custom, store, meta, sheetClass: 'report-a4 report-a4-landscape' }))
    expect(html).toContain('class="report-a4 report-a4-landscape hidden print:block"')
    expect(html).toContain('Quarter to date')
    expect(html).not.toContain('<h2>Summary</h2>')
    expect(html).toContain('Checked against bank')
    for (const l of ['Prepared by', 'Approved by', 'Signature', 'Date']) expect(html).toContain(`<span>${l}</span>`)
  })
  it('preview mode shows the sheet on screen instead of print-only', () => {
    const html = renderToStaticMarkup(createElement(ReportA4, { doc, store, meta, preview: true }))
    expect(html).toContain('class="report-a4 report-a4-preview"')
    expect(html).not.toContain('hidden print:block')
  })
  it('landscape uses its own A4 landscape named page', () => {
    const css = readFileSync(join(process.cwd(), 'app', 'globals.css'), 'utf8')
    expect(css).toMatch(/@page a4l\s*\{\s*size: A4 landscape;\s*margin: 12mm;/)
    expect(css).toMatch(/\.report-a4-landscape \{\s*page: a4l;/)
  })
  it('the builder prints one sheet through PrintPortal, never window.print', () => {
    const src = readFileSync(join(process.cwd(), 'components', 'admin', 'reports', 'ReportBuilder.tsx'), 'utf8')
    expect(src.match(/<PrintPortal>/g)).toHaveLength(1)
    expect(src).toContain('usePrintOnce')
    expect(src).not.toContain('window.print')
  })
})
