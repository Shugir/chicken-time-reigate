// The four tracking steps, in words that fit how the food reaches the customer.
// The step *index* comes from lib/account/order-progress so /track and /account
// can never disagree about where an order is; only the wording differs, because
// a collection customer is told "Ready for collection", not "Out for delivery".

import { CheckCircle2, ChefHat, Package, Truck, type LucideIcon } from 'lucide-react'
import { trackingStep, type TrackableOrder } from '@/lib/account/order-progress'

export interface TrackStep {
  label: string
  icon: LucideIcon
}

const DELIVERY_STEPS: TrackStep[] = [
  { label: 'Order received', icon: CheckCircle2 },
  { label: 'In the kitchen', icon: ChefHat },
  { label: 'Out for delivery', icon: Truck },
  { label: 'Delivered', icon: CheckCircle2 },
]

const PICKUP_STEPS: TrackStep[] = [
  { label: 'Order received', icon: CheckCircle2 },
  { label: 'In the kitchen', icon: ChefHat },
  { label: 'Ready for collection', icon: Package },
  { label: 'Collected', icon: CheckCircle2 },
]

export function trackSteps(orderType: string | null | undefined): TrackStep[] {
  return orderType === 'pickup' ? PICKUP_STEPS : DELIVERY_STEPS
}

export interface TrackableStepOrder extends TrackableOrder {
  order_type?: string | null
}

/**
 * Which of the four steps the order is on. Delegated to `trackingStep` so a
 * `ready` order sits at step 2 for both delivery and collection, matching the
 * account hub rather than stalling in the kitchen.
 */
export function trackStepIndex(order: TrackableStepOrder): number {
  return trackingStep({ status: order.status, delivery_status: order.delivery_status })
}
