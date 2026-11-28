import { describe, it, expect } from 'vitest'
import {
  trackingStep,
  statusLabel,
  statusTone,
  elapsedLabel,
  isLiveStatus,
  type TrackableOrder,
} from './account/order-progress'

// Live import of the page's historical helper is replaced by the pure module.

function order(over: Partial<TrackableOrder> = {}): TrackableOrder {
  return { status: 'pending', delivery_status: null, ...over }
}

describe('trackingStep', () => {
  it('starts at Placed before the kitchen picks it up', () => {
    expect(trackingStep(order({ status: 'pending' }))).toBe(0)
  })

  it('advances to Kitchen while preparing', () => {
    expect(trackingStep(order({ status: 'preparing' }))).toBe(1)
  })

  // The bug this module exists for: a ready order used to sit on Kitchen.
  it('advances to On Way when the food is ready', () => {
    expect(trackingStep(order({ status: 'ready' }))).toBe(2)
  })

  it('advances to On Way when dispatched', () => {
    expect(trackingStep(order({ status: 'dispatched' }))).toBe(2)
  })

  it('advances to On Way when out for delivery', () => {
    expect(trackingStep(order({ status: 'preparing', delivery_status: 'out_for_delivery' }))).toBe(2)
  })

  it('completes at Done when delivered', () => {
    expect(trackingStep(order({ status: 'delivered' }))).toBe(3)
  })

  it('completes when only delivery_status says delivered', () => {
    expect(trackingStep(order({ status: 'dispatched', delivery_status: 'delivered' }))).toBe(3)
  })

  it('never lets a failed delivery read as Done', () => {
    expect(trackingStep(order({ status: 'failed', delivery_status: 'failed' }))).toBeLessThan(3)
  })

  it('treats a held order as still in the kitchen', () => {
    expect(trackingStep(order({ status: 'preparing', delivery_status: 'on_hold' }))).toBe(1)
  })

  // Awaiting acceptance is not in the kitchen yet: the card is authorised but
  // the shop has not taken the order, so the stepper must sit on Placed.
  it('keeps an order awaiting acceptance at Placed', () => {
    expect(trackingStep(order({ status: 'pending_approval' }))).toBe(0)
  })

  it('never advances a rejected order past Placed', () => {
    // The shop's rejection is recorded as `cancelled` (order_status has no `rejected`).
    expect(trackingStep(order({ status: 'cancelled' }))).toBe(0)
  })
})

describe('statusLabel', () => {
  it('names ready as Ready, not Preparing', () => {
    expect(statusLabel(order({ status: 'ready' }))).toBe('Ready')
  })

  it('names a failed delivery Failed', () => {
    expect(statusLabel(order({ status: 'failed', delivery_status: 'failed' }))).toBe('Failed')
  })

  it('names out for delivery as On the Way', () => {
    expect(statusLabel(order({ status: 'preparing', delivery_status: 'out_for_delivery' }))).toBe('On the Way')
  })

  it('falls back to Pending for an unknown status', () => {
    expect(statusLabel(order({ status: 'weird' }))).toBe('Pending')
  })

  it('says a rejected order was rejected, not Pending', () => {
    expect(statusLabel(order({ status: 'cancelled' }))).toBe('Rejected')
  })

  it('names an order awaiting the shop as Awaiting acceptance', () => {
    expect(statusLabel(order({ status: 'pending_approval' }))).toBe('Awaiting acceptance')
  })

  it('does not call a post-dispatch cancellation a rejection', () => {
    expect(statusLabel(order({ status: 'cancelled', delivery_status: 'out_for_delivery' }))).toBe('Cancelled')
  })
})

describe('statusTone', () => {
  it('gives failure a danger tone', () => {
    expect(statusTone(order({ delivery_status: 'failed' }))).toBe('danger')
  })

  it('gives delivery a success tone', () => {
    expect(statusTone(order({ status: 'delivered' }))).toBe('success')
  })

  it('gives live work a warm tone', () => {
    expect(statusTone(order({ status: 'preparing' }))).toBe('live')
  })

  it('gives a rejected order a danger tone', () => {
    expect(statusTone(order({ status: 'cancelled' }))).toBe('danger')
  })
})

describe('isLiveStatus', () => {
  it('is live while the order is moving', () => {
    expect(isLiveStatus(order({ status: 'preparing' }))).toBe(true)
    expect(isLiveStatus(order({ status: 'ready' }))).toBe(true)
  })

  it('is not live once finished or failed', () => {
    expect(isLiveStatus(order({ status: 'delivered' }))).toBe(false)
    expect(isLiveStatus(order({ delivery_status: 'failed' }))).toBe(false)
  })

  it('is not live once rejected', () => {
    expect(isLiveStatus(order({ status: 'cancelled' }))).toBe(false)
  })
})

describe('elapsedLabel', () => {
  const now = new Date('2026-11-27T12:00:00Z')

  it('reads just placed under a minute', () => {
    expect(elapsedLabel('2026-11-27T11:59:40Z', now)).toBe('Placed just now')
  })

  it('reads minutes below an hour', () => {
    expect(elapsedLabel('2026-11-27T11:48:00Z', now)).toBe('Placed 12 min ago')
  })

  it('uses the singular for one minute', () => {
    expect(elapsedLabel('2026-11-27T11:59:00Z', now)).toBe('Placed 1 min ago')
  })

  it('reads hours and minutes past the hour', () => {
    expect(elapsedLabel('2026-11-27T10:35:00Z', now)).toBe('Placed 1 hr 25 min ago')
  })

  it('drops the minutes on a clean hour', () => {
    expect(elapsedLabel('2026-11-27T11:00:00Z', now)).toBe('Placed 1 hr ago')
  })

  it('never goes negative on a clock skew', () => {
    expect(elapsedLabel('2026-11-27T12:00:30Z', now)).toBe('Placed just now')
  })
})
