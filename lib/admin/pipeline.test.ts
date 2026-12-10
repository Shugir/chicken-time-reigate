import { describe, it, expect } from 'vitest'
import { countPipeline, isMoneyTaken } from './pipeline'

describe('isMoneyTaken (shared by Dashboard, Analytics and Reports)', () => {
  it('counts an order cancelled after it was charged, never a released hold or unpaid checkout', () => {
    expect(isMoneyTaken({ status: 'delivered' })).toBe(true)
    expect(isMoneyTaken({ status: 'cancelled', stripe_payment_intent_id: 'pi', refunded_amount: '49.82' })).toBe(true)
    expect(isMoneyTaken({ status: 'cancelled', stripe_payment_intent_id: 'pi', accepted_at: '2026-12-10T04:00:00Z' })).toBe(true)
    expect(isMoneyTaken({ status: 'cancelled', stripe_payment_intent_id: 'pi', accepted_at: null, refunded_amount: 0 })).toBe(false)
    expect(isMoneyTaken({ status: 'cancelled', stripe_payment_intent_id: null, refunded_amount: 5 })).toBe(false)
    expect(isMoneyTaken({ status: 'pending_approval', stripe_payment_intent_id: 'pi' })).toBe(false)
    expect(isMoneyTaken({ status: 'pending' })).toBe(false)
  })
})

describe('countPipeline', () => {
  it('counts an authorised order awaiting the shop under pending_approval', () => {
    expect(countPipeline([{ status: 'pending_approval' }]).pending_approval).toBe(1)
  })

  it('does not count an unpaid checkout as a decision waiting for the shop', () => {
    // `pending` is an abandoned checkout whose card was never authorised; the kitchen
    // does not show it, so the dashboard must not claim it is waiting either.
    expect(countPipeline([{ status: 'pending' }]).pending_approval).toBe(0)
  })

  it('counts one order per status across a mixed queue', () => {
    const counts = countPipeline([
      { status: 'pending_approval' },
      { status: 'preparing' },
      { status: 'ready' },
      { status: 'dispatched' },
      { status: 'delivered' },
    ])
    expect(counts).toEqual({
      pending_approval: 1,
      preparing: 1,
      ready: 1,
      dispatched: 1,
      delivered: 1,
      failed: 0,
    })
  })

  it('ignores a status the pipeline does not track', () => {
    expect(countPipeline([{ status: 'cancelled' }]).pending_approval).toBe(0)
  })
})

import { countsAsRevenue, needsDriver } from './pipeline'

describe('needsDriver (Dispatch inbox rule)', () => {
  const base = { order_type: 'delivery', driver_id: null }
  it('is true only for a ready delivery with no driver', () => {
    expect(needsDriver({ ...base, status: 'ready' })).toBe(true)
  })
  it('ignores an unpaid, abandoned checkout', () => {
    expect(needsDriver({ ...base, status: 'pending' })).toBe(false)
  })
  it('ignores orders not yet ready, finished, cancelled, collected or already assigned', () => {
    for (const status of ['pending_approval', 'preparing', 'dispatched', 'delivered', 'cancelled', 'failed', 'returned']) {
      expect(needsDriver({ ...base, status }), status).toBe(false)
    }
    expect(needsDriver({ status: 'ready', order_type: 'pickup', driver_id: null })).toBe(false)
    expect(needsDriver({ status: 'ready', order_type: 'delivery', driver_id: 'd1' })).toBe(false)
  })
})

describe('countsAsRevenue', () => {
  it('excludes abandoned, awaiting-capture and cancelled orders', () => {
    expect(['pending', 'pending_approval', 'cancelled'].map(countsAsRevenue)).toEqual([false, false, false])
    expect(['preparing', 'ready', 'dispatched', 'delivered'].map(countsAsRevenue)).toEqual([true, true, true, true])
  })
})
