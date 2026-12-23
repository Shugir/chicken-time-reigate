import net from 'node:net'
import { vatBreakdownGbp, type VatDisplay } from './vat'
import { buildTicket, dealPricesOf, receiptCharges, type AppliedDeal, type TicketItem } from '@/lib/orders/ticket-model'
import { formatCell, type ReportDoc, type ReportMeta, type StoreHeader } from '@/lib/reports/doc'

const WIDTH = 48
const ESC = '\x1b'
const GS = '\x1d'

/**
 * Formats a long string into lines of max WIDTH, splitting on spaces.
 */
function wrapLine(s: string): string[] {
  if (s.length <= WIDTH) return [s]
  const words = s.split(' ')
  const lines: string[] = []
  let cur = ''
  for (const w of words) {
    const next = cur ? cur + ' ' + w : w
    if (next.length > WIDTH) {
      if (cur) lines.push(cur)
      cur = w
    } else {
      cur = next
    }
  }
  if (cur) lines.push(cur)
  return lines
}

/**
 * Creates a two-column row. If the left side is too long, it wraps.
 */
function formatRow(l: string, r: string): string {
  if (l.length + r.length + 1 > WIDTH) {
    return l + '\n' + ' '.repeat(WIDTH - r.length) + r + '\n'
  }
  return l + ' '.repeat(WIDTH - l.length - r.length) + r + '\n'
}

/** The order row an ESC/POS slip prints. */
export interface PrintableOrder {
  id: string
  created_at: string
  order_type?: string | null
  total_amount: number
  delivery_fee?: number | string | null
  customer_name?: string | null
  customer_phone?: string | null
  customer_notes?: string | null
  delivery_address?: string | null
  delivery_postcode?: string | null
  order_items?: TicketItem[]
  applied_deals?: AppliedDeal[] | null
}

/**
 * Generates the raw ESC/POS bytes for an order receipt.
 */
export interface PrintStore {
  /** Header phone; blank prints no line. */
  phone?: string | null
  /** VAT display settings; null prints no VAT lines. */
  vat?: VatDisplay | null
}

export function generateReceiptBuffer(order: PrintableOrder, driverName?: string, store: PrintStore = {}): Buffer {
  const chunks: string[] = []
  const rule = '-'.repeat(WIDTH) + '\n'
  const GBP = (n: number) => '\xa3' + Number(n).toFixed(2) // 0xA3 = £ in latin1 (CP850/PC858)

  // 1. Initialize
  chunks.push(ESC + '@')
  
  // 2. Header
  chunks.push(ESC + 'a\x01') // Center
  chunks.push(ESC + 'E\x01') // Bold On
  chunks.push(GS + '!\x11')  // Double size
  chunks.push('CHICKEN TIME\nREIGATE\n')
  chunks.push(GS + '!\x00')  // Normal size
  chunks.push(ESC + 'E\x00') // Bold Off
  const phone = store.phone?.trim()
  chunks.push(`${phone ? `${phone}\n` : ''}newchickentime.com\n`)
  
  // 3. Order Info
  chunks.push(ESC + 'a\x00') // Left
  chunks.push(rule)
  const date = new Date(order.created_at)
  chunks.push(formatRow('Order', '#' + order.id.slice(-6).toUpperCase()))
  chunks.push(formatRow('Date', date.toLocaleDateString('en-GB')))
  chunks.push(formatRow('Time', date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })))
  if (order.customer_name) chunks.push(formatRow('Customer', order.customer_name))
  if (order.customer_phone) chunks.push(formatRow('Phone', order.customer_phone))
  chunks.push(rule)

  // 4. Items — the same model the HTML slips print from: each deal box with its
  // contents and customisations, then standalone items with identical rows merged. A
  // legacy order used to print one row per unit, 29 ungrouped "1x" lines at £6.98 each.
  const items: TicketItem[] = order.order_items ?? []
  const ticket = buildTicket(items, {
    customerNotes: order.customer_notes,
    appliedDeals: order.applied_deals ?? [],
    dealPrices: dealPricesOf(items),
    dealNames: Object.fromEntries(
      ((order.applied_deals ?? []) as { deal_id: string; name: string }[]).map((d) => [d.deal_id, d.name]),
    ),
  })
  const subtotal = ticket.itemsValue
  const linePrice = (n: number) => GBP(n)

  if (ticket.packs.length > 0) {
    chunks.push(ESC + 'E\x01' + '[DEAL PACKS]' + ESC + 'E\x00\n')
    for (const pack of ticket.packs) {
      chunks.push(ESC + 'E\x01')
      chunks.push(formatRow(`${pack.quantity}x ${pack.name.toUpperCase()}`, linePrice(pack.linesValue - pack.saving)))
      chunks.push(ESC + 'E\x00')
      for (const line of pack.lines) {
        chunks.push(formatRow(`  ${line.quantity}x ${line.name}`, linePrice(line.lineTotal)))
        for (const removal of line.removals) chunks.push(formatRow(`    *** ${removal}`, ''))
        for (const c of line.customisations.filter((x) => !x.startsWith('NO '))) {
          wrapLine(`    ${c}`).forEach((l) => chunks.push(l + '\n'))
        }
        if (line.notes) wrapLine(`    !! ${line.notes}`).forEach((l) => chunks.push(l + '\n'))
      }
      if (pack.saving > 0) chunks.push(formatRow('  Deal saving', '-' + linePrice(pack.saving)))
    }
  }

  if (ticket.individuals.lines.length > 0) {
    if (ticket.packs.length > 0) chunks.push(ESC + 'E\x01' + '[INDIVIDUAL ITEMS]' + ESC + 'E\x00\n')
    for (const line of ticket.individuals.lines) {
      chunks.push(formatRow(`${line.quantity}x ${line.name}`, linePrice(line.lineTotal)))
      const extrasValue = line.lineTotal - line.unitPrice * line.quantity
      if (extrasValue > 0.001) {
        chunks.push(ESC + 'E\x01' + formatRow('  Spicy/extras included', linePrice(extrasValue)) + ESC + 'E\x00')
      }
      for (const removal of line.removals) chunks.push(formatRow(`  *** ${removal}`, ''))
      for (const c of line.customisations.filter((x) => !x.startsWith('NO '))) {
        wrapLine(`  ${c}`).forEach((l) => chunks.push(l + '\n'))
      }
      if (line.notes) wrapLine(`  * ${line.notes}`).forEach((l) => chunks.push(l + '\n'))
    }
  }

  // 5. Totals
  const isPickup = order.order_type === 'pickup'
  chunks.push(rule)
  chunks.push(formatRow('Subtotal', GBP(subtotal)))
  if (ticket.saving > 0) {
    chunks.push(formatRow('Deal saving', '-' + GBP(ticket.saving)))
  }
  const charges = receiptCharges({
    itemsTotal: subtotal - ticket.saving, total: Number(order.total_amount), deliveryFee: order.delivery_fee, pickup: isPickup,
  })
  if (charges.discount > 0) chunks.push(formatRow('Discount', '-' + GBP(charges.discount)))
  if (isPickup) {
    chunks.push(formatRow('Collection', 'FREE'))
  } else {
    chunks.push(formatRow('Delivery', GBP(charges.delivery)))
  }
  chunks.push(ESC + 'E\x01') // Bold On
  chunks.push(formatRow('TOTAL', GBP(order.total_amount)))
  chunks.push(ESC + 'E\x00') // Bold Off
  const vat = vatBreakdownGbp(store.vat ?? null, order.total_amount)
  if (vat) {
    chunks.push(formatRow(vat.label, GBP(vat.vatPence / 100)))
    chunks.push(formatRow('Net (ex VAT)', GBP(vat.netPence / 100)))
    if (vat.numberLine) chunks.push(vat.numberLine + '\n')
  }

  // 6. Delivery Details / Collection Banner
  if (isPickup) {
    chunks.push(rule)
    chunks.push(ESC + 'a\x01') // Center
    chunks.push(ESC + 'E\x01') // Bold On
    chunks.push(GS + '!\x11')  // Double size
    chunks.push('*** COLLECTION ***\n')
    chunks.push(GS + '!\x00')  // Normal size
    chunks.push(ESC + 'E\x00') // Bold Off
    chunks.push(ESC + 'a\x00') // Left
    if (order.customer_name) chunks.push(order.customer_name + '\n')
    if (order.customer_phone) chunks.push(order.customer_phone + '\n')
    if (order.customer_notes) {
      wrapLine('NOTE: ' + order.customer_notes).forEach(l => chunks.push(l + '\n'))
    }
  } else if (order.delivery_address) {
    chunks.push(rule)
    chunks.push(ESC + 'a\x01') // Center
    chunks.push(ESC + 'E\x01') // Bold On
    chunks.push('--- DELIVERY DETAILS ---\n')
    chunks.push(ESC + 'a\x00') // Left
    chunks.push(ESC + 'E\x00') // Bold Off
    if (order.customer_name) chunks.push(order.customer_name + '\n')
    if (order.customer_phone) chunks.push(order.customer_phone + '\n')
    wrapLine(order.delivery_address).forEach(l => chunks.push(l + '\n'))
    if (order.delivery_postcode) chunks.push(order.delivery_postcode.toUpperCase() + '\n')
    if (order.customer_notes) {
      wrapLine('NOTE: ' + order.customer_notes).forEach(l => chunks.push(l + '\n'))
    }
  }

  // 7. Footer
  chunks.push(rule)
  chunks.push(ESC + 'a\x01') // Center
  if (driverName) chunks.push('Driver: ' + driverName + '\n')
  chunks.push('Thank you for your order!\n')
  
  // 8. Feed and Cut
  chunks.push(ESC + 'd\x02') // Feed 2 lines
  chunks.push(GS + 'VA\x03') // Full cut

  return Buffer.from(chunks.join(''), 'latin1')
}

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
  const out: string[] = [ESC + '@', ESC + 'a\x01', ESC + 'E\x01', store.name + '\n', ESC + 'E\x00']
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
