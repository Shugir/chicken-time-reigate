import { describe, it, expect } from 'vitest'
import { trackSteps, trackStepIndex } from './steps'
import { trackingStep } from '@/lib/account/order-progress'

describe('trackSteps', () => {
  it('gives a delivery order the four delivery steps', () => {
    expect(trackSteps('delivery').map((s) => s.label)).toEqual([
      'Order received',
      'In the kitchen',
      'Out for delivery',
      'Delivered',
    ])
  })

  it('gives a collection order its own ready step', () => {
    expect(trackSteps('pickup').map((s) => s.label)).toEqual([
      'Order received',
      'In the kitchen',
      'Ready for collection',
      'Collected',
    ])
  })

  it('always returns exactly four steps, so the index and the labels cannot drift apart', () => {
    expect(trackSteps('pickup')).toHaveLength(4)
    expect(trackSteps('delivery')).toHaveLength(4)
    expect(trackSteps(null)).toHaveLength(4)
  })

  it('treats a missing order type as delivery', () => {
    expect(trackSteps(null)).toEqual(trackSteps('delivery'))
    expect(trackSteps(undefined)).toEqual(trackSteps('delivery'))
  })
})

describe('trackStepIndex', () => {
  it('agrees with the account tracker for every status', () => {
    const statuses = ['pending', 'preparing', 'ready', 'dispatched', 'delivered']
    const deliveryStatuses = [null, 'pending', 'out_for_delivery', 'delivered', 'failed']

    for (const status of statuses) {
      for (const delivery_status of deliveryStatuses) {
        expect(trackStepIndex({ status, delivery_status })).toBe(trackingStep({ status, delivery_status }))
      }
    }
  })

  it('does not leave a ready delivery order stuck in the kitchen', () => {
    expect(trackStepIndex({ status: 'ready', delivery_status: null })).toBe(2)
  })

  it('does not leave a ready collection order stuck in the kitchen', () => {
    expect(trackStepIndex({ status: 'ready', delivery_status: null, order_type: 'pickup' })).toBe(2)
  })

  it('marks a delivered order as complete', () => {
    expect(trackStepIndex({ status: 'delivered', delivery_status: 'delivered' })).toBe(3)
  })
})
