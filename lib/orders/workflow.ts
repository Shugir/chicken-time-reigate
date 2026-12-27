// What staff may do next with an order in Order Management > Orders. Pure, and used by both
// the screen (which buttons to show) and the API (which steps to allow). The steps themselves
// are the ones the /ops boards take: lib/orders/transitions.ts.

export const WORKFLOW_ACTIONS = ['accept', 'ready', 'assign', 'complete', 'cancel'] as const
export type WorkflowAction = (typeof WORKFLOW_ACTIONS)[number]

export function isWorkflowAction(value: unknown): value is WorkflowAction {
  return typeof value === 'string' && (WORKFLOW_ACTIONS as readonly string[]).includes(value)
}

/**
 * `assign` is what sends a delivery out: as in /ops, an order goes out for delivery by being
 * given a driver. An unpaid checkout (`pending`) and a finished order allow nothing.
 */
export function workflowActions(order: { status: string; order_type: string | null }): WorkflowAction[] {
  switch (order.status) {
    case 'pending_approval': return ['accept', 'cancel']
    case 'preparing':        return ['ready', 'cancel']
    case 'ready':            return [order.order_type === 'pickup' ? 'complete' : 'assign', 'cancel']
    case 'dispatched':       return ['complete', 'assign', 'cancel']
    case 'returned':         return ['assign', 'cancel']
    default:                 return []
  }
}

const STATUS_LABELS: Record<string, string> = {
  pending: 'Unpaid checkout',
  pending_approval: 'Incoming',
  dispatched: 'Out for delivery',
}

/** The status as staff read it; anything without its own wording is capitalised. */
export function orderStatusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status.charAt(0).toUpperCase() + status.slice(1)
}

/** The tabs on the Orders screen. */
export const ORDER_VIEWS = [
  { key: 'active',    label: 'Active',           statuses: ['pending_approval', 'preparing', 'ready', 'dispatched', 'returned'] },
  { key: 'incoming',  label: 'Incoming',         statuses: ['pending_approval'] },
  { key: 'preparing', label: 'Preparing',        statuses: ['preparing'] },
  { key: 'ready',     label: 'Ready',            statuses: ['ready'] },
  { key: 'out',       label: 'Out for delivery', statuses: ['dispatched'] },
  { key: 'returned',  label: 'Returned',         statuses: ['returned'] },
  { key: 'completed', label: 'Completed',        statuses: ['delivered'] },
  { key: 'closed',    label: 'Cancelled & failed', statuses: ['cancelled', 'failed'] },
] as const
export type OrderView = (typeof ORDER_VIEWS)[number]['key']
