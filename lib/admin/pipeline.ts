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

/**
 * The Dispatch inbox (app/api/admin/dispatch/route.ts): delivery orders the kitchen has
 * marked ready that have no driver yet. The dashboard's "not assigned to a driver" alert
 * uses the same filter, so the two screens can never disagree.
 */
export const NEEDS_DRIVER = { status: 'ready', order_type: 'delivery' } as const

export function needsDriver(o: { status: string; order_type: string | null; driver_id?: string | null }): boolean {
  return o.status === NEEDS_DRIVER.status && o.order_type === NEEDS_DRIVER.order_type && !o.driver_id
}
