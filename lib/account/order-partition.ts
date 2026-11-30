// Which tab of /account an order belongs in.
//
// The old split was built by exclusion: "everything that is not delivered and not
// failed". That let a kitchen-declined order through into Active, because a decline is
// stored as `cancelled` (order_status has no `rejected` member) and `delivery_status` is
// null on it — so it matched the .or() that was looking for "no delivery status". This
// module decides by inclusion instead: only states that are genuinely still moving are
// live, and everything else is history.

import { isStaleAbandoned } from './order-progress'

export interface PartitionableOrder {
  status: string
  delivery_status?: string | null
  /** Set when the kitchen declined: that order is finished, never live. */
  rejection_reason?: string | null
  created_at?: string
}

/** The states in which food is genuinely still on its way to the customer. */
const LIVE_STATUSES = ['pending_approval', 'preparing', 'ready', 'dispatched'] as const

/**
 * True while an order still has something to happen to it.
 *
 * `pending` is a checkout that never completed: it stays visible for an hour after the
 * customer is bounced back from Stripe, then leaves (an unpaid row must not linger).
 */
export function isActiveOrder(order: PartitionableOrder, now: Date = new Date()): boolean {
  const deliveryStatus = order.delivery_status ?? null
  if (order.rejection_reason) return false
  if (deliveryStatus === 'failed' || deliveryStatus === 'delivered') return false
  if (order.status === 'delivered' || order.status === 'cancelled') return false
  if (order.status === 'pending') {
    return !isStaleAbandoned({ status: order.status, delivery_status: deliveryStatus, created_at: order.created_at }, now)
  }
  return (LIVE_STATUSES as readonly string[]).includes(order.status)
}

/** Everything the customer is done with: delivered, declined, cancelled, failed. */
export function isTerminalOrder(order: PartitionableOrder, now: Date = new Date()): boolean {
  return !isActiveOrder(order, now)
}

/** One pass, so an order can never appear in both tabs or vanish from the screen. */
export function partitionOrders<T extends PartitionableOrder>(
  orders: T[],
  now: Date = new Date(),
): { active: T[]; history: T[] } {
  const active: T[] = []
  const history: T[] = []
  for (const order of orders) {
    if (isActiveOrder(order, now)) active.push(order)
    else history.push(order)
  }
  return { active, history }
}
