// What the customer is told about their order, in one pure place.
//
// The kitchen has three answers for an order that is waiting on it — still deciding,
// accepted, or declined — and /track and /account must say the same thing about each.
// Everything here is derived from the row alone, so it can be unit tested without a
// database, a clock or a network.
import { AFTER_PAYMENT_PATH } from '@/lib/post-order-nav'

//
// `orders.status` is the order_status enum, which has NO `rejected` member: a kitchen
// rejection is stored as `cancelled` and explains itself in `rejection_reason`. A
// cancellation after dispatch is not a rejection (the food had already left), so the two
// are told apart by `delivery_status`.

export type JourneyKind = 'awaiting' | 'in-progress' | 'complete' | 'declined' | 'unknown'
export type StepState = 'done' | 'current' | 'upcoming' | 'next' | 'failed' | 'pending'

export interface JourneyStep {
  label: string
  state: StepState
  /** Drawn with a tick. */
  done: boolean
  /** The step the order is on (or waiting on). */
  current: boolean
  /** Drawn with a cross: the outcome the customer must not miss. */
  failed: boolean
  /** A subtle live pulse (only ever on a step that is genuinely waiting). */
  pulse: boolean
}

export interface OrderJourney {
  kind: JourneyKind
  /** The one-line answer: "Waiting for kitchen to accept", "Order declined by the kitchen". */
  headline: string
  /** Supporting sentence, or null when the headline says enough. */
  detail: string | null
  /** Short pill word. */
  badge: string
  trail: JourneyStep[]
  /** The kitchen's reason, when it gave one. */
  reason: string | null
  /**
   * True when no reason was recorded: the UI shows `reasonFallback` in a calmer voice
   * rather than leaving the customer with an empty "Reason:" line.
   */
  reasonIsFallback: boolean
  reasonFallback: string
  /** Plain statement about the money, for a declined order. Null otherwise. */
  paymentNote: string | null
  /** When the kitchen accepted, if the row recorded it. */
  acceptedAt: string | null
  recoveryHref: string | null
  recoveryLabel: string | null
  /** No further changes are expected, so the page stops polling. */
  isTerminal: boolean
}

export interface JourneyInput {
  status: string
  delivery_status?: string | null
  order_type?: string | null
  accepted_at?: string | null
  created_at?: string | null
  rejection_reason?: string | null
}

export const DEFAULT_REASON_FALLBACK =
  'The kitchen did not give a reason. Please call us if you would like to know more.'

export const PAYMENT_RELEASED_NOTE =
  'Your card authorisation has been released — you have not been charged.'

export const AWAITING_DETAIL =
  "We've received your order and sent it to the kitchen. Your card hold will only be charged once accepted."

/** The five milestones of a live order, in the words that fit how the food arrives. */
export const JOURNEY_STEPS = {
  delivery: ['Order received', 'Accepted', 'In the kitchen', 'Out for delivery', 'Delivered'],
  pickup: ['Order received', 'Accepted', 'In the kitchen', 'Ready for collection', 'Collected'],
} as const

/** Steps for a declined order: what happened, in two beats. Never a forward journey. */
const DECLINED_STEPS = {
  delivery: ['Order received', 'Order declined'],
  pickup: ['Order received', 'Order declined'],
} as const

/** Steps while the kitchen is still deciding. */
const AWAITING_STEPS = ['Order received', 'Order accepted'] as const

const step = (label: string, state: StepState): JourneyStep => ({
  label,
  state,
  done: state === 'done',
  current: state === 'current' || state === 'next',
  failed: state === 'failed',
  pulse: state === 'current' || state === 'next',
})

const isPickup = (orderType?: string | null) => orderType === 'pickup'

/** Only a rejection (never accepted) is a decline; a cancellation after dispatch is not. */
export function isDeclined(order: JourneyInput): boolean {
  return order.status === 'cancelled' && order.delivery_status !== 'out_for_delivery'
}

/** No more changes are expected, so live updates can stop. */
export function isTerminalStatus(order: Pick<JourneyInput, 'status' | 'delivery_status'>): boolean {
  if (order.status === 'delivered') return true
  if (order.status === 'cancelled') return true
  if (order.delivery_status === 'delivered') return true
  return false
}

/**
 * Which milestone a live order has reached, 0–4:
 * 0 received · 1 accepted · 2 in the kitchen · 3 out / ready · 4 done.
 *
 * `pending_approval` sits on 0 because the shop has not taken it yet, and acceptance is
 * therefore still to come.
 */
function reachedStep(order: JourneyInput): number {
  if (order.delivery_status === 'delivered' || order.status === 'delivered') return 4
  if (order.status === 'dispatched' || order.delivery_status === 'out_for_delivery') return 3
  if (order.status === 'ready') return 3
  if (order.status === 'preparing') return 2
  // Accepted at some point, then sent back to the shop floor / held.
  if (order.accepted_at) return 2
  return 0
}

function forwardTrail(labels: readonly string[], at: number): JourneyStep[] {
  return labels.map((label, index) =>
    step(label, index < at ? 'done' : index === at ? 'current' : 'upcoming'),
  )
}

export function trailFor(kind: JourneyKind, orderType?: string | null): JourneyStep[] {
  const pickup = isPickup(orderType)
  if (kind === 'declined') {
    const labels = pickup ? DECLINED_STEPS.pickup : DECLINED_STEPS.delivery
    return labels.map((label, index) => step(label, index === 0 ? 'done' : 'failed'))
  }
  if (kind === 'awaiting') {
    return AWAITING_STEPS.map((label, index) => step(label, index === 0 ? 'done' : 'next'))
  }
  if (kind === 'in-progress' || kind === 'complete') {
    const labels = pickup ? JOURNEY_STEPS.pickup : JOURNEY_STEPS.delivery
    const at = kind === 'complete' ? 4 : 2
    return forwardTrail(labels, at)
  }
  return []
}

export function orderJourney(order: JourneyInput): OrderJourney {
  const pickup = isPickup(order.order_type)
  const acceptedAt = order.accepted_at ?? null
  const reason = order.rejection_reason?.trim() || null
  const base = {
    reason,
    reasonIsFallback: false,
    reasonFallback: DEFAULT_REASON_FALLBACK,
    paymentNote: null as string | null,
    acceptedAt,
    recoveryHref: null as string | null,
    recoveryLabel: null as string | null,
  }

  // 1. Declined by the kitchen (or cancelled before it left).
  if (isDeclined(order)) {
    const decline = order.status === 'cancelled' && reason !== null
    return {
      ...base,
      kind: 'declined',
      headline: decline ? 'Order declined by the kitchen' : 'Order cancelled',
      detail: null,
      badge: decline ? 'Declined' : 'Cancelled',
      trail: trailFor('declined', order.order_type),
      reasonIsFallback: reason === null,
      paymentNote: PAYMENT_RELEASED_NOTE,
      recoveryHref: AFTER_PAYMENT_PATH,
      recoveryLabel: 'Browse deals',
      isTerminal: true,
    }
  }

  // 2. A cancelled delivery that had already left is still a closed order.
  if (order.status === 'cancelled') {
    return {
      ...base,
      kind: 'declined',
      headline: 'Order cancelled',
      detail: null,
      badge: 'Cancelled',
      trail: trailFor('declined', order.order_type),
      reasonIsFallback: reason === null,
      paymentNote: null,
      recoveryHref: AFTER_PAYMENT_PATH,
      recoveryLabel: 'Browse deals',
      isTerminal: true,
    }
  }

  // 3. Waiting on the kitchen.
  if (order.status === 'pending_approval') {
    return {
      ...base,
      kind: 'awaiting',
      headline: 'Waiting for kitchen to accept',
      detail: AWAITING_DETAIL,
      badge: 'Waiting',
      trail: trailFor('awaiting', order.order_type),
      isTerminal: false,
    }
  }

  // 4. A paid checkout that has not been picked up by the kitchen yet.
  if (order.status === 'pending') {
    return {
      ...base,
      kind: 'awaiting',
      headline: 'Waiting for kitchen to accept',
      detail: AWAITING_DETAIL,
      badge: 'Waiting',
      trail: trailFor('awaiting', order.order_type),
      isTerminal: false,
    }
  }

  // 5. Finished.
  if (isTerminalStatus(order)) {
    const labels = pickup ? JOURNEY_STEPS.pickup : JOURNEY_STEPS.delivery
    return {
      ...base,
      kind: 'complete',
      headline: pickup ? 'Order collected' : 'Order delivered',
      detail: null,
      badge: pickup ? 'Collected' : 'Delivered',
      trail: labels.map((label) => step(label, 'done')),
      isTerminal: true,
    }
  }

  // 6. Every other live status: accepted, and moving forward.
  const at = reachedStep(order)
  const labels = pickup ? JOURNEY_STEPS.pickup : JOURNEY_STEPS.delivery
  return {
    ...base,
    kind: 'in-progress',
    headline: at >= 3
      ? (pickup ? 'Ready for collection' : 'Out for delivery')
      : 'Order accepted — now in the kitchen',
    detail: null,
    badge: at >= 3 ? (pickup ? 'Ready' : 'On the way') : 'In the kitchen',
    trail: forwardTrail(labels, at),
    acceptedAt,
    isTerminal: false,
  }
}
