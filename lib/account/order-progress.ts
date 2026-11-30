// Order progress for a customer's own order. Pure so the stepper mapping can be
// tested without the database; the admin transitions live in lib/order-status.ts.

export interface TrackableOrder {
  status:          string
  delivery_status: string | null
}

export type StatusTone = 'danger' | 'success' | 'live'

export const PROGRESS_STEPS = ['Placed', 'Kitchen', 'On Way', 'Done'] as const

const DELIVERED = 3
const ON_WAY = 2
const KITCHEN = 1
const PLACED = 0

function isDelivered(order: TrackableOrder): boolean {
  return order.delivery_status === 'delivered' || order.status === 'delivered'
}

function isFailed(order: TrackableOrder): boolean {
  // The shop's rejection is stored as `cancelled` (order_status has no `rejected`).
  return order.delivery_status === 'failed' || order.status === 'cancelled'
}

/**
 * How far along the four steps the order is.
 *
 * `ready` belongs at On Way, not Kitchen: the kitchen finished its job, so the
 * stepper must not sit still on Kitchen while the status badge says Ready. A
 * failed delivery is held at Kitchen so it never reads as complete.
 */
export function trackingStep(order: TrackableOrder): number {
  // A rejected order was never accepted, so it must not creep past Placed. A
  // cancellation after dispatch is not a rejection and keeps its real progress.
  if (order.status === 'cancelled' && order.delivery_status !== 'out_for_delivery') return PLACED
  if (isFailed(order)) return KITCHEN
  if (isDelivered(order)) return DELIVERED
  if (order.delivery_status === 'out_for_delivery' || order.status === 'dispatched') return ON_WAY
  if (order.status === 'ready') return ON_WAY
  if (order.status === 'preparing') return KITCHEN
  return PLACED
}

export function statusLabel(order: TrackableOrder): string {
  // Only a rejection (never accepted) is called Rejected; a cancellation after the
  // food left the kitchen is not a rejection and keeps its own wording.
  if (order.status === 'cancelled' && order.delivery_status !== 'out_for_delivery') return 'Rejected'
  if (order.status === 'cancelled') return 'Cancelled'
  if (isFailed(order)) return 'Failed'
  if (isDelivered(order)) return 'Delivered'
  if (order.delivery_status === 'out_for_delivery' || order.status === 'dispatched') return 'On the Way'
  if (order.status === 'ready') return 'Ready'
  if (order.status === 'preparing') return 'Preparing'
  if (order.status === 'pending_approval') return 'Awaiting acceptance'
  // `pending` is a checkout whose Stripe session never completed: the card was never
  // authorised, so nobody is cooking it. Calling it "Pending" implied the shop had it.
  if (order.status === 'pending') return 'Abandoned'
  return 'Pending'
}

/**
 * How long an abandoned checkout stays in the customer's Active Orders. A customer who
 * has just been bounced back from Stripe should still see their order for a moment,
 * but a never-paid row must not linger among live orders for days.
 */
export const ABANDONED_VISIBLE_MS = 60 * 60 * 1000

/** True when a `pending` row is an abandoned checkout old enough to leave Active Orders. */
export function isStaleAbandoned(order: TrackableOrder & { created_at?: string }, now: Date = new Date()): boolean {
  if (order.status !== 'pending' || !order.created_at) return false
  const age = now.getTime() - new Date(order.created_at).getTime()
  return Number.isFinite(age) && age > ABANDONED_VISIBLE_MS
}

export function statusTone(order: TrackableOrder): StatusTone {
  if (isFailed(order)) return 'danger'
  if (isDelivered(order)) return 'success'
  return 'live'
}

/** True while the order is still moving, which drives the pulse dot. */
export function isLiveStatus(order: TrackableOrder): boolean {
  return !isFailed(order) && !isDelivered(order)
}

const MINUTE_MS = 60_000

/** "Placed 12 min ago". Reads created_at only; never invent an ETA. */
export function elapsedLabel(createdAt: string, now: Date = new Date()): string {
  const elapsedMs = now.getTime() - new Date(createdAt).getTime()
  // A negative difference means clock skew, not a future order.
  if (!Number.isFinite(elapsedMs) || elapsedMs < MINUTE_MS) return 'Placed just now'

  const totalMinutes = Math.floor(elapsedMs / MINUTE_MS)
  if (totalMinutes < 60) {
    return totalMinutes === 1 ? 'Placed 1 min ago' : `Placed ${totalMinutes} min ago`
  }

  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  const hourPart = hours === 1 ? '1 hr' : `${hours} hr`
  return minutes === 0 ? `Placed ${hourPart} ago` : `Placed ${hourPart} ${minutes} min ago`
}
