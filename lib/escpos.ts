// Slips as ESC/POS text for the Epson receipt printer. No Node imports: the screens build
// slips in the browser and send them over Bluetooth.
//
// A slip is a string with one character per byte (latin1); slipBytes() turns it into bytes.

import { vatBreakdownGbp, type VatDisplay } from './vat'
import { buildTicket, dealPricesOf, receiptCharges, type AppliedDeal, type TicketItem, type TicketView } from './orders/ticket-model'
import type { PackingLine } from './orders/packing-view'
import { gbp as penceText, londonDateTime, type RefundReceiptData } from './refunds/refund-receipt'
import { formatCell, type ReportDoc, type ReportMeta, type StoreHeader } from './reports/doc'
import { formatDate, formatTime, formatTimeFull } from './utils/format-date'

/** Characters per line in the printer's standard font: 48 on 80mm paper, 35 on 58mm. */
export type SlipWidth = 48 | 35

const ESC = '\x1b'
const GS = '\x1d'
/** Reset, then the WPC1252 character table. The printer starts on PC437, where the byte for "£" prints "ú". */
const INIT = ESC + '@' + ESC + 't\x10'
const BOLD = ESC + 'E\x01'
const BOLD_OFF = ESC + 'E\x00'
const CENTER = ESC + 'a\x01'
const LEFT = ESC + 'a\x00'
const NORMAL = GS + '!\x00'
/** Feed clear of the cutter, then cut. */
const CUT = ESC + 'd\x02' + GS + 'VA\x03'

/** Double size, or double height only on 58mm paper, where double width fits just 17 characters. */
const big = (width: SlipWidth) => GS + (width === 48 ? '!\x11' : '!\x01')

const gbp = (n: number) => '\xa3' + Number(n).toFixed(2)

/** Splits text into lines of at most `width`, on spaces, keeping its indent. */
export function wrapLine(s: string, width: number): string[] {
  if (s.length <= width) return [s]
  const indent = /^ */.exec(s)![0]
  const room = width - indent.length
  const lines: string[] = []
  let cur = ''
  for (let word of s.trim().split(/ +/)) {
    while (word.length > room) {
      if (cur) { lines.push(cur); cur = '' }
      lines.push(word.slice(0, room))
      word = word.slice(room)
    }
    const next = cur ? `${cur} ${word}` : word
    if (next.length > room) { lines.push(cur); cur = word } else cur = next
  }
  if (cur) lines.push(cur)
  return lines.map((l) => indent + l)
}

/** Left and right text on one row. A long left side wraps underneath. */
export function formatRow(l: string, r: string, width: number): string {
  // A right side that leaves no room for the left (a long customer name) goes on its own row.
  if (r.length > width / 2 && l.length + r.length + 1 > width) {
    return [l, ...wrapLine(r, width).map((x) => x.padStart(width))].join('\n') + '\n'
  }
  const [first, ...rest] = wrapLine(l, width - r.length - 1)
  return [first.padEnd(width - r.length) + r, ...rest].join('\n') + '\n'
}

/**
 * Text the printer can show. Customers type names and notes, so control characters, which
 * the printer would obey as commands, become spaces.
 */
function printable(s: string): string {
  return s
    .replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014]/g, '-')
    .replace(/[\x00-\x1f\x7f-\x9f]+/g, ' ')
    .replace(/[^\x00-\xff]/gu, '?')
}

const clean = <T>(value: T): T =>
  JSON.parse(JSON.stringify(value), (_, v) => (typeof v === 'string' ? printable(v) : v))

export function slipBytes(slip: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(slip, (c) => c.charCodeAt(0))
}

/** The order row a slip prints. */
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

export interface ReceiptOptions {
  width?: SlipWidth
  driverName?: string
  /** Header phone; blank prints no line. */
  phone?: string | null
  /** VAT display settings; null prints no VAT lines. */
  vat?: VatDisplay | null
}

/** Collects a slip's pieces at one paper width. */
function slipWriter(width: SlipWidth) {
  const out: string[] = [INIT]
  const wrap = (s: string) => wrapLine(s, width).join('\n') + '\n'
  return {
    raw: (s: string) => { out.push(s) },
    text: (s: string) => { out.push(wrap(s)) },
    bold: (s: string) => { out.push(BOLD + wrap(s) + BOLD_OFF) },
    row: (l: string, r: string) => { out.push(formatRow(l, r, width)) },
    boldRow: (l: string, r: string) => { out.push(BOLD + formatRow(l, r, width) + BOLD_OFF) },
    rule: () => { out.push('-'.repeat(width) + '\n') },
    title: (s: string) => { out.push(CENTER + BOLD + big(width) + s + '\n' + NORMAL + BOLD_OFF) },
    end: () => out.join('') + CUT,
  }
}

type Writer = ReturnType<typeof slipWriter>

/** What a cook has to act on: removals, additions, then the line's note. */
function lineDetails(w: Writer, line: PackingLine, indent: string) {
  for (const removal of line.removals) w.bold(`${indent}*** ${removal}`)
  for (const c of line.customisations.filter((x) => !x.startsWith('NO '))) w.text(indent + c)
  if (line.notes) w.bold(`${indent}!! ${line.notes}`)
}

// The same model the HTML slips print from: each deal box with its contents and
// customisations, then standalone items with identical rows merged.
function ticketOf(order: PrintableOrder): TicketView {
  const items = order.order_items ?? []
  return buildTicket(items, {
    customerNotes: order.customer_notes,
    appliedDeals: order.applied_deals ?? [],
    dealPrices: dealPricesOf(items),
  })
}

const orderRef = (id: string) => '#' + id.slice(-6).toUpperCase()

/** The customer's receipt. */
export function receiptSlip(source: PrintableOrder, options: ReceiptOptions = {}): string {
  const { width = 48 } = options
  const { driverName, phone, vat: vatSettings } = clean({ ...options })
  const order = clean(source)
  const w = slipWriter(width)
  const isPickup = order.order_type === 'pickup'

  w.title('NEW CHICKEN TIME\nREIGATE')
  if (phone?.trim()) w.raw(phone.trim() + '\n')
  w.raw('newchickentime.com\n' + LEFT)
  w.rule()
  w.row('Order', orderRef(order.id))
  w.row('Date', formatDate(order.created_at))
  w.row('Time', formatTime(order.created_at))
  if (order.customer_name) w.row('Customer', order.customer_name)
  if (order.customer_phone) w.row('Phone', order.customer_phone)
  w.rule()

  const ticket = ticketOf(order)
  if (ticket.packs.length > 0) {
    w.bold('[DEAL PACKS]')
    for (const pack of ticket.packs) {
      w.boldRow(`${pack.quantity}x ${pack.name.toUpperCase()}`, gbp(pack.linesValue - pack.saving))
      for (const line of pack.lines) {
        w.row(`  ${line.quantity}x ${line.name}`, gbp(line.lineTotal))
        lineDetails(w, line, '    ')
      }
      if (pack.saving > 0) w.row('  Deal saving', '-' + gbp(pack.saving))
    }
  }
  if (ticket.individuals.lines.length > 0) {
    if (ticket.packs.length > 0) w.bold('[INDIVIDUAL ITEMS]')
    for (const line of ticket.individuals.lines) {
      w.row(`${line.quantity}x ${line.name}`, gbp(line.lineTotal))
      const extrasValue = line.lineTotal - line.unitPrice * line.quantity
      if (extrasValue > 0.001) w.boldRow('  Spicy/extras included', gbp(extrasValue))
      lineDetails(w, line, '  ')
    }
  }

  w.rule()
  w.row('Subtotal', gbp(ticket.itemsValue))
  if (ticket.saving > 0) w.row('Deal saving', '-' + gbp(ticket.saving))
  const charges = receiptCharges({
    itemsTotal: ticket.itemsValue - ticket.saving, total: Number(order.total_amount), deliveryFee: order.delivery_fee, pickup: isPickup,
  })
  if (charges.discount > 0) w.row('Discount', '-' + gbp(charges.discount))
  if (isPickup) w.row('Collection', 'FREE')
  else w.row('Delivery', gbp(charges.delivery))
  w.boldRow('TOTAL', gbp(order.total_amount))
  const vat = vatBreakdownGbp(vatSettings ?? null, order.total_amount)
  if (vat) {
    w.row(vat.label, gbp(vat.vatPence / 100))
    w.row('Net (ex VAT)', gbp(vat.netPence / 100))
    if (vat.numberLine) w.text(vat.numberLine)
  }

  if (isPickup || order.delivery_address) {
    w.rule()
    if (isPickup) w.title(width === 48 ? '*** COLLECTION ***' : 'COLLECTION')
    else w.raw(CENTER + BOLD + '--- DELIVERY DETAILS ---\n' + BOLD_OFF)
    w.raw(LEFT)
    if (order.customer_name) w.text(order.customer_name)
    if (order.customer_phone) w.text(order.customer_phone)
    if (!isPickup) {
      w.text(order.delivery_address!)
      if (order.delivery_postcode) w.bold(order.delivery_postcode.toUpperCase())
    }
    if (order.customer_notes) w.bold('NOTE: ' + order.customer_notes)
  }

  w.rule()
  w.raw(CENTER)
  if (driverName) w.text('Driver: ' + driverName)
  w.raw('Thank you for your order!\n')
  return w.end()
}

/** The kitchen ticket, with the same content as the one the browser prints. */
export function kitchenSlip(source: PrintableOrder, { width = 48 }: { width?: SlipWidth } = {}): string {
  const order = clean(source)
  const w = slipWriter(width)
  w.raw(CENTER)
  w.bold('NEW CHICKEN TIME')
  w.title('KITCHEN TICKET')
  w.raw(LEFT)
  w.rule()
  w.boldRow('Order', orderRef(order.id))
  w.row('Time', formatTime(order.created_at))
  if (order.customer_name) w.row('Customer', order.customer_name)
  if (order.delivery_address) w.text('Address: ' + order.delivery_address)
  if (order.customer_phone) w.row('Phone', order.customer_phone)
  w.rule()

  const ticket = ticketOf(order)
  const line = (l: PackingLine) => {
    w.boldRow(`  ${l.quantity}x ${l.name}`, gbp(l.lineTotal))
    lineDetails(w, l, '    ')
  }
  for (const pack of ticket.packs) {
    w.boldRow(`[DEAL] ${pack.quantity}x ${pack.name.toUpperCase()}`, `${pack.itemCount} items`)
    pack.lines.forEach(line)
    w.rule()
  }
  if (ticket.individuals.lines.length > 0) {
    w.bold('[INDIVIDUAL ITEMS]')
    ticket.individuals.lines.forEach(line)
    w.rule()
  }
  if (ticket.customerNotes) {
    w.bold(`!! CUSTOMER NOTE: ${ticket.customerNotes.toUpperCase()}`)
    w.rule()
  }
  w.boldRow('TOTAL', gbp(order.total_amount))
  w.raw('\n' + CENTER + `Printed ${formatTimeFull(new Date())}\n`)
  return w.end()
}

/** The refund receipt, with the same content as the one the browser prints. */
export function refundSlip(source: RefundReceiptData, { width = 48 }: { width?: SlipWidth } = {}): string {
  const data = clean(source)
  const money = (pence: number) => printable(penceText(pence))
  const w = slipWriter(width)
  w.raw(CENTER)
  w.bold(data.storeName.toUpperCase())
  if (data.storeAddress) w.text(data.storeAddress)
  if (data.storePhone) w.text(data.storePhone)
  if (data.vat?.numberLine) w.text(data.vat.numberLine)
  w.title('REFUND RECEIPT')
  w.raw(LEFT)
  w.rule()
  w.boldRow('Order', data.orderRef)
  w.row('Refund ID', data.stripeRefundId ?? '-')
  w.row('Date', londonDateTime(data.refundedAt))
  if (data.customerName) w.row('Customer', data.customerName)
  if (data.customerContact) w.row('Contact', data.customerContact)
  w.rule()
  w.boldRow('Type', data.typeLabel)
  for (const item of data.items) w.text(`  ${item.quantity}x ${item.name}`)
  w.row('Reason', data.reason)
  if (data.note) w.text('Note: ' + data.note)
  w.rule()
  w.row('Original paid', money(data.originalPence))
  w.boldRow('REFUNDED NOW', money(data.refundedNowPence))
  if (data.vat) w.row(data.vat.label, money(data.vat.vatPence))
  w.row('Refunded to date', money(data.refundedToDatePence))
  w.boldRow('Net balance', money(data.netPence))
  w.rule()
  w.row('Issued by', data.issuedBy)
  w.raw('\n' + CENTER)
  w.bold('Manager / Customer Copy')
  return w.end()
}

/** A report summary (Z-Report and friends), with the same content as the 80mm browser print. */
export function reportSlip(source: { doc: ReportDoc; store: StoreHeader; meta: ReportMeta }, { width = 48 }: { width?: SlipWidth } = {}): string {
  const { doc, store, meta } = clean({ doc: source.doc, store: source.store, meta: source.meta })
  const cell = (...args: Parameters<typeof formatCell>) => printable(formatCell(...args))
  const w = slipWriter(width)
  w.raw(CENTER)
  w.bold(store.name)
  if (store.address) w.text(store.address)
  if (store.phone) w.text(store.phone)
  if (store.vatNumber) w.text('VAT No: ' + store.vatNumber)
  w.rule()
  w.bold(doc.title.toUpperCase())
  w.text(meta.rangeLabel)
  w.raw(LEFT)
  w.rule()
  for (const k of doc.kpis) (k.strong ? w.boldRow : w.row)(k.label, cell(k.value, k.kind))
  for (const s of doc.sections) {
    if (!s.thermal) continue
    const [label, value] = s.thermal
    const kind = s.columns.find((c) => c.key === value)?.kind ?? 'text'
    w.rule()
    w.bold(s.title.toUpperCase())
    if (s.rows.length === 0) w.text(s.empty ?? 'Nothing to show.')
    for (const r of s.rows) w.row(String(r[label] ?? ''), cell(r[value] ?? null, kind))
    if (s.total) w.boldRow(String(s.total[label] ?? 'Total'), cell(s.total[value] ?? null, kind))
  }
  w.rule()
  w.text('Generated ' + meta.generatedAt)
  w.text('By ' + meta.preparedBy)
  return w.end()
}

/** Shows whether the paper width is right and the pound sign prints. */
export function testSlip(width: SlipWidth): string {
  const w = slipWriter(width)
  w.title('NEW CHICKEN TIME')
  w.raw('Printer connected\n' + LEFT)
  w.rule()
  w.text('The dashed line above should fill one row, edge to edge.')
  w.row('Pound sign', gbp(1.5))
  return w.end()
}
