/**
 * The poll the track page runs must stop once the order can no longer change.
 *
 * `useTrackOrder` owns the interval, so this exercises the exact rule it applies after
 * every fetch and every realtime update (`isTerminalStatus`) against a stand-in interval
 * on a fake clock: no sleeping, no network.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { isTerminalStatus } from '@/lib/track/journey'

const POLL_MS = 15_000

describe('track polling', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  /** A stand-in for the hook's interval: it skips a tick once the order is terminal. */
  function startPoll(initial: { status: string; delivery_status: string | null }) {
    let live = !isTerminalStatus(initial)
    let order = initial
    const fetchOrder = vi.fn()
    const tick = () => { if (live) fetchOrder() }
    const interval = setInterval(tick, POLL_MS)
    return {
      interval,
      fetchOrder,
      // What the hook does after every fetch and every realtime update.
      update(next: { status: string; delivery_status: string | null }) {
        order = next
        live = !isTerminalStatus(next)
      },
      get order() { return order },
    }
  }

  it('keeps polling while the kitchen is still deciding', () => {
    const poll = startPoll({ status: 'pending_approval', delivery_status: null })
    vi.advanceTimersByTime(POLL_MS * 3)
    expect(poll.fetchOrder).toHaveBeenCalledTimes(3)
    clearInterval(poll.interval)
  })

  it('keeps polling while the order is in the kitchen', () => {
    const poll = startPoll({ status: 'preparing', delivery_status: null })
    vi.advanceTimersByTime(POLL_MS * 2)
    expect(poll.fetchOrder).toHaveBeenCalledTimes(2)
    clearInterval(poll.interval)
  })

  it('stops once the order is delivered', () => {
    const poll = startPoll({ status: 'dispatched', delivery_status: 'out_for_delivery' })
    vi.advanceTimersByTime(POLL_MS)
    expect(poll.fetchOrder).toHaveBeenCalledTimes(1)

    poll.update({ status: 'delivered', delivery_status: 'delivered' })
    vi.advanceTimersByTime(POLL_MS * 5)
    expect(poll.fetchOrder).toHaveBeenCalledTimes(1)
    clearInterval(poll.interval)
  })

  it('stops once the kitchen declines the order', () => {
    const poll = startPoll({ status: 'pending_approval', delivery_status: null })
    vi.advanceTimersByTime(POLL_MS)
    expect(poll.fetchOrder).toHaveBeenCalledTimes(1)

    // The rejection lands as `cancelled` (order_status has no `rejected`).
    poll.update({ status: 'cancelled', delivery_status: null })
    vi.advanceTimersByTime(POLL_MS * 5)
    expect(poll.fetchOrder).toHaveBeenCalledTimes(1)
    clearInterval(poll.interval)
  })

  it('stops for a cancelled order in every shape', () => {
    for (const delivery_status of [null, 'pending', 'out_for_delivery', 'failed']) {
      expect(isTerminalStatus({ status: 'cancelled', delivery_status })).toBe(true)
    }
  })

  it('never stops for a live order', () => {
    for (const status of ['pending', 'pending_approval', 'preparing', 'ready', 'dispatched']) {
      expect(isTerminalStatus({ status, delivery_status: null })).toBe(false)
    }
  })
})
