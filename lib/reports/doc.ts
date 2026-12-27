// One printable/exportable shape for every report: the screen, the A4 sheet, the 80mm
// slip, the ESC/POS ticket and the CSV are all rendered from a ReportDoc.

export type Kind = 'text' | 'money' | 'int' | 'pct' | 'minutes'
export type Cell = string | number | null

export interface Column { key: string; label: string; kind: Kind }
export interface Section {
  id: string
  title: string
  columns: Column[]
  rows: Record<string, Cell>[]
  /** A bold closing row (same keys as the columns). */
  total?: Record<string, Cell>
  /** On the 80mm slip, print this section as label/value lines from these two columns. */
  thermal?: [labelKey: string, valueKey: string]
  empty?: string
}
export interface Kpi { label: string; value: number | string; kind: Kind; strong?: boolean }

export interface ReportDoc {
  id: ReportId | 'custom'
  title: string
  /** Report Builder: a line under the title. */
  subtitle?: string
  kpis: Kpi[]
  sections: Section[]
  notes: string[]
  /** Paid orders whose real Stripe fee has not been synced yet. */
  missingFees?: number
  /** Report Builder: print a sign-off box with this note ('' for the box alone). */
  signoff?: string
}

export const REPORT_IDS = ['day_end', 'sales', 'pnl', 'refunds', 'stripe', 'deals', 'vouchers', 'loyalty', 'drivers'] as const
export type ReportId = (typeof REPORT_IDS)[number]
export const isReportId = (v: unknown): v is ReportId => REPORT_IDS.includes(v as ReportId)

export interface StoreHeader {
  name: string
  address: string | null
  phone: string | null
  /** Only when VAT display is on. */
  vatNumber: string | null
  vatRate: number | null
}

export interface ReportMeta {
  rangeLabel: string
  generatedAt: string
  preparedBy: string
  from: string
  to: string
}

const gbp = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' })

/** Display text for a value of a given kind. Money is integer pence. */
export function formatCell(v: Cell, kind: Kind): string {
  if (v === null || v === '') return kind === 'text' ? '' : '—'
  if (typeof v === 'string') return v
  if (v === 0) v = 0 // -0 (a negated zero) would print as "-£0.00"
  if (kind === 'money') return gbp.format(v / 100)
  if (kind === 'pct') return `${v.toFixed(1)}%`
  if (kind === 'minutes') return v > 0 && v < 1 ? '<1 min' : `${Math.round(v)} min`
  if (kind === 'int') return v.toLocaleString('en-GB')
  return String(v)
}

export const pct = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : 0)

/** RFC 4180 quoting. Text gets a leading ' when it looks like a formula, so spreadsheets never run it. */
export function csvCell(v: Cell, kind: Kind = 'text'): string {
  if (v === null) return ''
  let s: string
  if (typeof v === 'number') {
    if (v === 0) v = 0 // -0
    // Plain numbers (pounds to 2dp) so spreadsheets can sum them.
    s = kind === 'money' ? (v / 100).toFixed(2) : kind === 'pct' ? v.toFixed(2) : kind === 'minutes' ? String(Math.round(v)) : String(v)
  } else {
    s = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v
  }
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

const csvLabel = (c: Pick<Column, 'label' | 'kind'>) => (c.kind === 'money' ? `${c.label} (£)` : c.kind === 'pct' ? `${c.label} (%)` : c.label)

/** The UTF-8 byte-order mark, so Excel reads £ correctly. */
export const BOM = '\uFEFF'

/** The whole report as one CSV: a header block, the KPIs, then each section as its own table. */
export function reportCsv(doc: ReportDoc, store: StoreHeader, meta: ReportMeta): string {
  const text = (...cells: string[]) => cells.map((c) => csvCell(c)).join(',')
  const lines: string[] = [
    text(store.name), text(doc.title), ...(doc.subtitle ? [text(doc.subtitle)] : []), text(`Period: ${meta.rangeLabel}`), text(`Generated: ${meta.generatedAt} by ${meta.preparedBy}`),
  ]
  if (store.vatNumber) lines.push(text(`VAT reg: ${store.vatNumber}`))
  if (doc.kpis.length) lines.push('', text('Summary'), text('Measure', 'Value'))
  for (const k of doc.kpis) lines.push(`${csvCell(csvLabel(k))},${csvCell(k.value, k.kind)}`)
  for (const s of doc.sections) {
    lines.push('', text(s.title), s.columns.map((c) => csvCell(csvLabel(c))).join(','))
    for (const r of [...s.rows, ...(s.total ? [s.total] : [])]) lines.push(s.columns.map((c) => csvCell(r[c.key] ?? null, c.kind)).join(','))
  }
  for (const n of doc.notes) lines.push('', text(n))
  if (doc.signoff !== undefined) lines.push('', text('Sign-off'), ...(doc.signoff ? [text(doc.signoff)] : []), text('Prepared by', ''), text('Approved by', ''), text('Date', ''))
  return BOM + lines.join('\r\n')
}
