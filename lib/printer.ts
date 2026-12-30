import net from 'node:net'
import { ESC, formatRow as row, GS, INIT, wrapLine as wrap } from './escpos'
import { formatCell, type ReportDoc, type ReportMeta, type StoreHeader } from '@/lib/reports/doc'

const WIDTH = 48
const formatRow = (l: string, r: string) => row(l, r, WIDTH)
const wrapLine = (s: string) => wrap(s, WIDTH)

/**
 * Sends a buffer to a TCP printer.
 */
export async function sendToPrinter(buffer: Buffer, host: string = 'localhost', port: number = 9100): Promise<void> {
  return new Promise((resolve, reject) => {
    const socket = net.connect(port, host, () => {
      socket.write(buffer, () => {
        socket.end()
        resolve()
      })
    })

    socket.setTimeout(5000)
    socket.on('timeout', () => {
      socket.destroy()
      reject(new Error('Printer connection timed out'))
    })

    socket.on('error', (err) => {
      reject(err)
    })
  })
}

/**
 * ESC/POS bytes for a report summary (Z-Report and friends): header, KPIs, then each
 * section that has an 80mm form as label/value lines. Same content as the 80mm slip.
 */
export function generateReportBuffer(doc: ReportDoc, store: StoreHeader, meta: ReportMeta): Buffer {
  const RULE = '-'.repeat(WIDTH) + '\n'
  const out: string[] = [INIT, ESC + 'a\x01', ESC + 'E\x01', store.name + '\n', ESC + 'E\x00']
  if (store.address) wrapLine(store.address).forEach((l) => out.push(l + '\n'))
  if (store.phone) out.push(store.phone + '\n')
  if (store.vatNumber) out.push(`VAT No: ${store.vatNumber}\n`)
  out.push(RULE, ESC + 'E\x01', doc.title.toUpperCase() + '\n', ESC + 'E\x00', meta.rangeLabel + '\n', ESC + 'a\x00', RULE)
  for (const k of doc.kpis) {
    const line = formatRow(k.label, formatCell(k.value, k.kind))
    out.push(k.strong ? ESC + 'E\x01' + line + ESC + 'E\x00' : line)
  }
  for (const s of doc.sections) {
    if (!s.thermal) continue
    const [labelKey, valueKey] = s.thermal
    const kind = (key: string) => s.columns.find((c) => c.key === key)?.kind ?? 'text'
    out.push(RULE, ESC + 'E\x01', s.title.toUpperCase() + '\n', ESC + 'E\x00')
    if (s.rows.length === 0) out.push((s.empty ?? 'Nothing to show.') + '\n')
    for (const r of s.rows) out.push(formatRow(String(r[labelKey] ?? '').slice(0, WIDTH), formatCell(r[valueKey] ?? null, kind(valueKey))))
    if (s.total) out.push(ESC + 'E\x01' + formatRow(String(s.total[labelKey] ?? 'Total').slice(0, WIDTH), formatCell(s.total[valueKey] ?? null, kind(valueKey))) + ESC + 'E\x00')
  }
  out.push(RULE, `Generated ${meta.generatedAt}\n`, `By ${meta.preparedBy}\n`, ESC + 'd\x03', GS + 'VA\x03')
  // Thermal printers take latin1; anything outside it (en dash, emoji) becomes '?'.
  return Buffer.from(out.join('').replace(/[–—]/g, '-').replace(/[^\x00-\xff]/g, '?'), 'latin1')
}
