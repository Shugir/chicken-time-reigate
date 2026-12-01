// What GET /api/driver/orders sends a driver's phone, in the two shapes the board needs:
// the bag check for a live drop, and the shift's finished deliveries with its earnings.
//
// Pure on purpose: the route does auth and queries, these functions do the arithmetic and
// the grouping, so every rule (a deal box, a zero wage, an order from before the shift)
// is tested without a request, a cookie or a database.

import { buildTicket, ticketLines, type TicketItem } from '@/lib/orders/ticket-model'

/** Delivery outcome that counts a drop as finished. `returned`/`failed` do not. */
const DELIVERED = 'delivered'

export type DriverOrderItem = TicketItem

export interface DriverActiveOrder {
  id: string
  customer_name: string | null
  customer_phone: string | null
  delivery_address: string | null
  delivery_postcode: string | null
  customer_notes: string | null
  driver_notes: string | null
  total_amount: number
  created_at: string
  stop_sequence: number
  order_items: DriverOrderItem[]
}

export interface DriverCompletedOrder {
  id: string
  customer_name: string | null
  delivery_address: string | null
  delivery_postcode: string | null
  /** When the drop was closed (orders.updated_at: the repo records delivery there). */
  delivered_at: string
  /** Units on the order, so the driver can match it to the bag they handed over. */
  itemCount: number
}

export interface ShiftSummary {
  completedCount: number
  /** null when the shop has not configured a wage: no money figure may be shown. */
  perDeliveryWage: number | null
  /** Count × wage, …03 rounded. 0 when every delivery is unpaid or the wage is unset. */
  estimatedEarnings: number
}

export interface DriverOrdersPayload {
  orders: DriverActiveOrder[]
  completedToday: DriverCompletedOrder[]
  shiftSummary: ShiftSummary
  driver_id: string
  driver_name: string
}

// ── Bag check ────────────────────────────────────────────────────────────────

export interface BagChip {
  deals: number
  individuals: number
  /** Every unit in the order, deal contents included. */
  items: number
  /** e.g. "2 Deal Packs · 3 Individual items", or "1 Deal Pack · 1 item". */
  label: string
}

export interface DriverBuckets {
  deals: number
  individuals: number
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many)
/**
 * The one-line summary above the manifest. Written out here rather than in JSX so the
 * wording ("1 Deal Pack", not "1 Deal Packs") is covered by a test.
 */
export function bagChip(items: DriverOrderItem[]): BagChip {
  const ticket = buildTicket(items)
  const deals = ticket.packs.length
  const individuals = ticket.individuals.lines.length
  const count = ticket.packs.reduce((s, p) => s + p.itemCount, 0) + ticket.individuals.itemCount

  if (deals === 0 && individuals === 0) return { deals, individuals, items: 0, label: 'No items recorded' }

  const parts: string[] = []
  if (deals > 0) parts.push(`${deals} ${plural(deals, 'Deal Pack', 'Deal Packs')}`)
  // Individual *lines*, not units: "2 Individual items" reads better than "7 Individual items"
  // when three of them are the same drink.
  if (individuals > 0) parts.push(`${individuals} ${plural(individuals, 'Individual item', 'Individual items')}`)

  return { deals, individuals, items: count, label: parts.join(' · ') }
}

/** Every deal box on the order, as the packer built it (title from the order's deals). */
export function bagManifest(order: Pick<DriverActiveOrder, 'order_items' | 'customer_notes'>, dealNames?: Record<string, string>) {
  const ticket = buildTicket(order.order_items, {
    customerNotes: order.customer_notes,
    dealNames,
  })
  return { ticket, chip: bagChip(order.order_items) }
}

/** How many physical rows the manifest will draw: the one-tap expand decision. */
export function manifestLineCount(items: DriverOrderItem[]): number {
  const { ticket } = bagManifest({ order_items: items, customer_notes: null })
  return ticketLines(ticket).length
}

// ── Shift ────────────────────────────────────────────────────────────────────

/**
 * Midnight today in London, as an instant.
 *
 * "Today" means the restaurant's day, not the server's: a hosting box runs in UTC, so a
 * delivery at 00:30 BST would otherwise land in yesterday's shift. London is the only zone
 * the shop trades in (lib/track/london-time), and the offset is read off the clock rather
 * than assumed, so GMT and BST both resolve to the right midnight.
 */
export function startOfLondonDay(now: Date): Date {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London', hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now)
  const y = Number(parts.find((p) => p.type === 'year')?.value ?? '1970')
  const m = Number(parts.find((p) => p.type === 'month')?.value ?? '1')
  const d = Number(parts.find((p) => p.type === 'day')?.value ?? '1')
  // Midnight London written as if it were UTC, then shifted by the zone's offset that day.
  const naive = Date.UTC(y, m - 1, d, 0, 0, 0)
  return new Date(naive - offsetOfLondon(naive))
}

/** Milliseconds London is behind UTC at `instant`: -3600000 in summer (BST), 0 in winter. */
function offsetOfLondon(instant: number): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London', hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(instant))
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? '0')
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'))
  return asUtc - instant
}

/**
 * A delivery counts for today when it is delivered and was closed at or after the local
 * start of day. `updated_at` is the repo's delivery time (there is no delivered_at
 * column); a clock-skewed future timestamp still counts, a pre-dawn one does not.
 */
export function isCompletedToday(
  row: { delivery_status: string | null; updated_at: string },
  startOfDay: Date,
): boolean {
  if (row.delivery_status !== DELIVERED) return false
  const at = new Date(row.updated_at).getTime()
  return Number.isFinite(at) && at >= startOfDay.getTime()
}

export interface DriverCompletedRow {
  id: string
  customer_name: string | null
  delivery_address: string | null
  delivery_postcode: string | null
  delivery_status: string | null
  updated_at: string
  /** Units on the order, not just rows: a line of two counts twice. */
  order_items?: { quantity: number }[] | null
}

/** Newest first, capped so a long shift never sends an unbounded list to a phone. */
export const COMPLETED_TODAY_LIMIT = 50

export function completedToday(
  rows: DriverCompletedRow[],
  startOfDay: Date,
  limit = COMPLETED_TODAY_LIMIT,
): DriverCompletedOrder[] {
  return rows
    .filter((r) => isCompletedToday(r, startOfDay))
    .sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime())
    .slice(0, limit)
    .map((r) => ({
      id: r.id,
      customer_name: r.customer_name,
      delivery_address: r.delivery_address,
      delivery_postcode: r.delivery_postcode,
      delivered_at: r.updated_at,
      itemCount: (r.order_items ?? []).reduce((s, i) => s + (i.quantity ?? 0), 0),
    }))
}

/**
 * Count × per-delivery wage. The wage is a NOT NULL numeric defaulting to 0, so 0 means
 * "not configured" — the driver board then omits the £ figure entirely rather than
 * printing a confident £0.00 for a real shift's work.
 */
export function shiftSummary(completed: DriverCompletedOrder[], perDeliveryWage: number | null | undefined): ShiftSummary {
  const wage = Number(perDeliveryWage)
  const configured = Number.isFinite(wage) && wage > 0
  const completedCount = completed.length
  return {
    completedCount,
    perDeliveryWage: configured ? wage : null,
    estimatedEarnings: configured ? Math.round(completedCount * wage * 100) / 100 : 0,
  }
}

/** "4 drops · £18.00", or "4 drops" when no wage is configured. */
export function shiftStripLabel(summary: ShiftSummary): string {
  const drops = `${summary.completedCount} ${plural(summary.completedCount, 'drop', 'drops')}`
  if (summary.perDeliveryWage === null) return drops
  return `${drops} · £${summary.estimatedEarnings.toFixed(2)}`
}
