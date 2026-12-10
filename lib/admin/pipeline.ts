// The live pipeline the dashboard renders. `pending_approval` — not `pending` — is the
// one status a human has to act on, because the kitchen only lists authorised orders
// (see app/api/kitchen/orders/route.ts). `pending` is an abandoned checkout.

export const PIPELINE_STATUSES = [
  'pending_approval',
  'preparing',
  'ready',
  'dispatched',
  'delivered',
] as const

export interface Pipeline {
  pending_approval: number
  preparing: number
  ready: number
  dispatched: number
  delivered: number
  failed: number
}

export function countPipeline(rows: { status: string }[]): Pipeline {
  const counts: Pipeline = {
    pending_approval: 0,
    preparing: 0,
    ready: 0,
    dispatched: 0,
    delivered: 0,
    failed: 0,
  }
  for (const row of rows) {
    if (row.status in counts) counts[row.status as keyof Pipeline] += 1
  }
  return counts
}

/** A Stripe checkout that was opened but never paid. Not an order: never alert or count it. */
export const ABANDONED_STATUS = 'pending'

/**
 * Orders where money was actually taken. Excludes abandoned checkouts, authorised cards
 * still waiting for the shop to accept (manual capture), and rejected/cancelled orders
 * whose authorisation was released.
 */
const NO_REVENUE = new Set([ABANDONED_STATUS, 'pending_approval', 'cancelled'])
export const countsAsRevenue = (status: string) => !NO_REVENUE.has(status)

export interface PaidOrderFields {
  status: string
  stripe_payment_intent_id?: string | null
  accepted_at?: string | null
  refunded_amount?: number | string | null
}

/**
 * Cancelled after the card was charged: the shop accepted it (capture) or it has since been
 * refunded. Money was taken, so it counts and its refund nets it out. A rejected order's
 * card hold was released instead: never revenue, never refunded.
 */
export const chargedThenCancelled = (o: PaidOrderFields) =>
  o.status === 'cancelled' && !!o.stripe_payment_intent_id && (!!o.accepted_at || Number(o.refunded_amount ?? 0) > 0)

/** The one paid-sale rule shared by the Dashboard, Analytics and Reports. */
export const isPaidSale = (o: PaidOrderFields) => countsAsRevenue(o.status) || chargedThenCancelled(o)

export interface SaleRow extends PaidOrderFields { total_amount: number | string; created_at: string }
/** A completed refund. `orders.created_at` is when the refunded order was placed. */
export interface ProcessedRefund { amount_pence: number; created_at: string; orders?: { created_at?: string | null } | null }
export interface WindowMoney {
  /** Paid sales placed in the window. */
  orders: number
  /** Gross sales (inc. VAT), in pence: what paid orders placed in the window were charged. */
  gross: number
  /** Refunds processed in the window, in pence, whichever day their order was placed. */
  refunds: number
  /** Net sales (inc. VAT) = gross − refunds. */
  net: number
  /** The part of `refunds` for orders placed before the window. */
  earlierRefunds: number
}

const toPence = (v: number | string | null | undefined) => {
  const n = Math.round(Number(v ?? 0) * 100)
  return Number.isFinite(n) ? n : 0
}
const inWindow = (iso: string, startIso: string, endIso: string) => {
  const t = Date.parse(iso)
  return t >= Date.parse(startIso) && t < Date.parse(endIso)
}

/**
 * Money for one window [startIso, endIso) on the Stripe payout basis: sales count when the
 * order was placed, refunds when they were processed, so a closed day never changes later.
 */
export function windowMoney(orders: SaleRow[], refunds: ProcessedRefund[], startIso: string, endIso: string): WindowMoney {
  const sales = orders.filter((o) => isPaidSale(o) && inWindow(o.created_at, startIso, endIso))
  const done = refunds.filter((r) => inWindow(r.created_at, startIso, endIso))
  const gross = sales.reduce((s, o) => s + toPence(o.total_amount), 0)
  const refunded = done.reduce((s, r) => s + r.amount_pence, 0)
  return { orders: sales.length, gross, refunds: refunded, net: gross - refunded, earlierRefunds: earlierRefunds(done, startIso) }
}

/** Refunds (already in the window) for orders placed before `startIso`. */
export const earlierRefunds = (refunds: ProcessedRefund[], startIso: string) =>
  refunds.filter((r) => r.orders?.created_at && Date.parse(r.orders.created_at) < Date.parse(startIso)).reduce((s, r) => s + r.amount_pence, 0)

/**
 * The Dispatch inbox (app/api/admin/dispatch/route.ts): delivery orders the kitchen has
 * marked ready that have no driver yet. The dashboard's "not assigned to a driver" alert
 * uses the same filter, so the two screens can never disagree.
 */
export const NEEDS_DRIVER = { status: 'ready', order_type: 'delivery' } as const

export function needsDriver(o: { status: string; order_type: string | null; driver_id?: string | null }): boolean {
  return o.status === NEEDS_DRIVER.status && o.order_type === NEEDS_DRIVER.order_type && !o.driver_id
}
