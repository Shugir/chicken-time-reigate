import { describe, it, expect } from 'vitest'
import {
  canAccept,
  canReject,
  buildAcceptUpdate,
  buildRejectUpdate,
  INCOMING_STATUS,
  REJECTED_STATUS,
  ACCEPTED_STATUS,
  type AcceptableOrder,
} from './accept'

function order(over: Partial<AcceptableOrder> = {}): AcceptableOrder {
  return {
    status: 'pending_approval',
    stripe_payment_intent_id: 'pi_test_123',
    stripe_session_id: 'cs_test_123',
    ...over,
  }
}

describe('canAccept', () => {
  it('accepts an order awaiting the shop', () => {
    expect(canAccept(order())).toBe(true)
  })

  it('refuses an order that was already accepted', () => {
    expect(canAccept(order({ status: 'preparing' }))).toBe(false)
  })

  it('refuses a rejected order', () => {
    expect(canAccept(order({ status: 'cancelled' }))).toBe(false)
  })

  it('refuses an unpaid checkout that never authorised a card', () => {
    expect(canAccept(order({ status: 'pending' }))).toBe(false)
  })
})

describe('canReject', () => {
  it('rejects an order awaiting the shop', () => {
    expect(canReject(order())).toBe(true)
  })

  it('is idempotent: a second reject is refused', () => {
    expect(canReject(order({ status: 'cancelled' }))).toBe(false)
  })

  it('refuses to reject food already in the kitchen', () => {
    expect(canReject(order({ status: 'preparing' }))).toBe(false)
  })
})

describe('buildAcceptUpdate', () => {
  it('moves the order into the kitchen and records the acceptance time', () => {
    const update = buildAcceptUpdate(new Date('2026-11-27T12:00:00Z'))

    expect(update).toMatchObject({ status: 'preparing', accepted_at: '2026-11-27T12:00:00.000Z' })
  })

  it('clears any stale rejection reason', () => {
    expect(buildAcceptUpdate(new Date('2026-11-27T12:00:00Z')).rejection_reason).toBeNull()
  })
})

describe('buildRejectUpdate', () => {
  it('marks the order cancelled and stores the reason', () => {
    const update = buildRejectUpdate('Not enough stock')

    expect(update).toMatchObject({ status: 'cancelled', rejection_reason: 'Not enough stock' })
  })

  it('falls back to a readable reason when none is given', () => {
    expect(buildRejectUpdate('   ').rejection_reason).toBe('Not accepted by the shop')
  })
})

describe('status constants', () => {
  it('names the three states the kitchen flow depends on', () => {
    expect(INCOMING_STATUS).toBe('pending_approval')
    expect(ACCEPTED_STATUS).toBe('preparing')
    // order_status has no `rejected`: a rejection is a recorded cancellation.
    expect(REJECTED_STATUS).toBe('cancelled')
  })
})
