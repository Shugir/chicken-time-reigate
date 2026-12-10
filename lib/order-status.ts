// Pure functions for order status transitions — testable without DB

export type DriverAction = 'delivered' | 'return_to_kitchen' | 'refuse'
export type DeliveryOutcome = 'delivered' | 'failed'

export const REFUSE_REASON_MAX = 120

/**
 * A driver turns down an assigned delivery before leaving with it. The order goes back to the
 * Dispatch inbox (status ready, no driver: lib/admin/pipeline NEEDS_DRIVER) and remembers who
 * refused and why, so Dispatch does not hand it straight back to the same driver.
 */
export function buildDriverRefuseUpdate(driverId: string, reason: string | undefined, now: Date): Record<string, unknown> {
  const trimmed = reason?.trim().slice(0, REFUSE_REASON_MAX)
  return {
    status: 'ready',
    delivery_status: null,
    driver_id: null,
    stop_sequence: 1,
    refused_by_driver_id: driverId,
    refused_reason: trimmed || null,
    refused_at: now.toISOString(),
  }
}

export function buildDriverOrderUpdate(action: Exclude<DriverAction, 'refuse'>, return_reason?: string): Record<string, unknown> {
  if (action === 'delivered') {
    return { delivery_status: 'delivered', status: 'delivered' }
  }
  // return_to_kitchen: food physically back at restaurant — needs manager decision
  const update: Record<string, unknown> = {
    status: 'returned',
    delivery_status: 'returned',
    driver_id: null,
    stop_sequence: 1,
  }
  if (return_reason) update.return_reason = return_reason
  return update
}

export function buildKitchenDeliveryUpdate(
  delivery_status: DeliveryOutcome,
  failure_reason?: string,
): Record<string, unknown> {
  const update: Record<string, unknown> = { delivery_status, status: delivery_status }
  if (delivery_status === 'failed' && failure_reason) {
    update.failure_reason = failure_reason
  }
  return update
}

export function buildDispatchActionUpdate(
  action: 'delivered' | 'failed' | 'send_back' | 'remake' | 'cancel' | 'hold',
  reason?: string,
): Record<string, unknown> {
  switch (action) {
    case 'delivered':
      return { delivery_status: 'delivered', status: 'delivered' }
    case 'failed':
      return { delivery_status: 'failed', status: 'failed', failure_reason: reason ?? 'Unknown' }
    case 'send_back':
      return { status: 'preparing', delivery_status: null, driver_id: null, stop_sequence: 1 }
    case 'remake':
      // Food was damaged/cold — send back to kitchen prep queue for fresh make
      return { status: 'preparing', delivery_status: null, driver_id: null, stop_sequence: 1, return_reason: null }
    case 'cancel':
      return { status: 'cancelled', delivery_status: 'cancelled' }
    case 'hold':
      // Manager actively contacting customer — stays in returned section
      return { delivery_status: 'on_hold' }
  }
}
