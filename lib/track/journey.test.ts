import { describe, it, expect } from 'vitest'
import { orderJourney, trailFor, isTerminalStatus, JOURNEY_STEPS } from './journey'

const base = {
  status: 'pending_approval',
  delivery_status: null as string | null,
  order_type: 'delivery',
  accepted_at: null as string | null,
  created_at: '2026-11-30T06:10:00.000Z',
  rejection_reason: null as string | null,
}

const delivery = (over: Partial<typeof base> = {}) => orderJourney({ ...base, ...over })
const collection = (over: Partial<typeof base> = {}) =>
  orderJourney({ ...base, order_type: 'pickup', ...over })

describe('orderJourney — waiting for the kitchen', () => {
  it('tells the customer the kitchen is still deciding, and that the hold is not a charge', () => {
    const j = delivery({ status: 'pending_approval' })
    expect(j.kind).toBe('awaiting')
    expect(j.headline).toBe('Waiting for kitchen to accept')
    expect(j.detail).toContain('card hold will only be charged once accepted')
    expect(j.badge).toMatch(/waiting/i)
  })

  it('marks Order received done and Order accepted as the next step', () => {
    const j = delivery({ status: 'pending_approval' })
    expect(j.trail.map((s) => s.label)).toEqual(['Order received', 'Order accepted'])
    expect(j.trail.map((s) => s.state)).toEqual(['done', 'next'])
  })

  it('says the same for a collection order', () => {
    const j = collection({ status: 'pending_approval' })
    expect(j.headline).toBe('Waiting for kitchen to accept')
    expect(j.trail.map((s) => s.state)).toEqual(['done', 'next'])
  })
})

describe('orderJourney — accepted', () => {
  it('confirms acceptance and puts the food in the kitchen for delivery', () => {
    const j = delivery({ status: 'preparing', accepted_at: '2026-11-30T06:12:00.000Z' })
    expect(j.kind).toBe('in-progress')
    expect(j.headline).toBe('Order accepted — now in the kitchen')
    expect(j.trail.map((s) => `${s.label}:${s.state}`)).toEqual([
      'Order received:done',
      'Accepted:done',
      'In the kitchen:current',
      'Out for delivery:upcoming',
      'Delivered:upcoming',
    ])
  })

  it('uses collection wording for a pickup order', () => {
    const j = collection({ status: 'preparing' })
    expect(j.trail.map((s) => s.label)).toEqual([
      'Order received',
      'Accepted',
      'In the kitchen',
      'Ready for collection',
      'Collected',
    ])
  })

  it('reports the acceptance time when the order recorded one', () => {
    const j = delivery({ status: 'preparing', accepted_at: '2026-11-30T06:12:00.000Z' })
    expect(j.acceptedAt).toBe('2026-11-30T06:12:00.000Z')
  })
})

describe('orderJourney — ready, out, delivered', () => {
  it('moves ready delivery onto Out for delivery', () => {
    const j = delivery({ status: 'ready' })
    expect(j.trail.map((s) => s.state)).toEqual(['done', 'done', 'done', 'current', 'upcoming'])
  })

  it('moves dispatched onto Out for delivery with delivery done up to there', () => {
    const j = delivery({ status: 'dispatched', delivery_status: 'out_for_delivery' })
    expect(j.trail[3]).toMatchObject({ label: 'Out for delivery', state: 'current' })
  })

  it('shows a delivered order complete, with nothing still to come', () => {
    const j = delivery({ status: 'delivered', delivery_status: 'delivered' })
    expect(j.kind).toBe('complete')
    expect(j.trail.every((s) => s.state === 'done')).toBe(true)
    expect(j.trail.some((s) => s.state === 'upcoming')).toBe(false)
  })

  it('shows a collected order complete', () => {
    const j = collection({ status: 'delivered', delivery_status: 'delivered' })
    expect(j.kind).toBe('complete')
    expect(j.trail.at(-1)).toMatchObject({ label: 'Collected', state: 'done' })
  })

  it('puts a ready collection order on Ready for collection', () => {
    const j = collection({ status: 'ready' })
    expect(j.trail[3]).toMatchObject({ label: 'Ready for collection', state: 'current' })
  })
})

describe('orderJourney — declined', () => {
  it('replaces the forward journey with a two-step outcome', () => {
    const j = delivery({ status: 'cancelled', rejection_reason: 'Sold out of wings' })
    expect(j.kind).toBe('declined')
    expect(j.headline).toBe('Order declined by the kitchen')
    expect(j.trail.map((s) => `${s.label}:${s.state}`)).toEqual([
      'Order received:done',
      'Order declined:failed',
    ])
  })

  it('never mentions the kitchen, delivery or delivery milestones', () => {
    const j = delivery({ status: 'cancelled', rejection_reason: 'Sold out of wings' })
    for (const step of ['In the kitchen', 'Out for delivery', 'Delivered', 'Ready for collection']) {
      expect(j.trail.some((s) => s.label === step)).toBe(false)
    }
  })

  it('carries the kitchen reason through, and reassures the card was released', () => {
    const j = delivery({ status: 'cancelled', rejection_reason: 'Sold out of wings' })
    expect(j.reason).toBe('Sold out of wings')
    expect(j.reasonIsFallback).toBe(false)
    expect(j.paymentNote).toMatch(/authorisation has been released/i)
    expect(j.paymentNote).toMatch(/not been charged/i)
  })

  it('uses a calm fallback when no reason was recorded', () => {
    const j = delivery({ status: 'cancelled', rejection_reason: null })
    expect(j.reason).toBeNull()
    expect(j.reasonIsFallback).toBe(true)
    expect(j.reasonFallback).toMatch(/did not give a reason/i)
  })

  it('calls a shop decline Declined, and a cancelled order Cancelled', () => {
    expect(delivery({ status: 'cancelled', rejection_reason: 'x' }).headline).toBe('Order declined by the kitchen')
    // A cancellation after dispatch was not a kitchen decline: the food already left.
    expect(delivery({ status: 'cancelled', delivery_status: 'out_for_delivery' }).headline).toBe('Order cancelled')
  })

  it('offers the way back to the deals', () => {
    expect(delivery({ status: 'cancelled' }).recoveryHref).toBe('/deals')
    expect(delivery({ status: 'cancelled' }).recoveryLabel).toBe('Browse deals')
    expect(delivery({ status: 'cancelled', rejection_reason: 'x' }).recoveryHref).toBe('/deals')
    expect(delivery({ status: 'cancelled', delivery_status: 'out_for_delivery' }).recoveryHref).toBe('/deals')
  })
})

describe('terminal states', () => {
  it('stops live updates once the order can no longer change', () => {
    expect(isTerminalStatus({ status: 'delivered', delivery_status: null })).toBe(true)
    expect(isTerminalStatus({ status: 'cancelled', delivery_status: null })).toBe(true)
    expect(isTerminalStatus({ status: 'preparing', delivery_status: null })).toBe(false)
    expect(isTerminalStatus({ status: 'pending_approval', delivery_status: null })).toBe(false)
  })

  it('treats a declined journey as terminal, whatever the reason', () => {
    expect(orderJourney({ ...base, status: 'cancelled' }).isTerminal).toBe(true)
    expect(orderJourney({ ...base, status: 'delivered', delivery_status: 'delivered' }).isTerminal).toBe(true)
    expect(orderJourney({ ...base, status: 'preparing' }).isTerminal).toBe(false)
  })
})

describe('journey steps', () => {
  it('defines both journeys with the same number of steps so the progress maths is shared', () => {
    expect(JOURNEY_STEPS.delivery).toHaveLength(5)
    expect(JOURNEY_STEPS.pickup).toHaveLength(5)
    // 0 received, 1 accepted, 2 kitchen, 3 out/ready, 4 done
    expect(JOURNEY_STEPS.delivery[1]).toBe('Accepted')
    expect(JOURNEY_STEPS.pickup[1]).toBe('Accepted')
  })

  it('exposes just the forward half for a declined order', () => {
    expect(trailFor('declined', 'delivery')).toHaveLength(2)
    expect(trailFor('awaiting', 'delivery')).toHaveLength(2)
    expect(trailFor('in-progress', 'delivery')).toHaveLength(5)
  })
})
