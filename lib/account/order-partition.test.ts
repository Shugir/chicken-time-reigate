import { describe, it, expect } from 'vitest'
import { partitionOrders, isActiveOrder, isTerminalOrder, type PartitionableOrder } from './order-partition'

/**
 * Which tab an order belongs in. The Active tab is the customer's "what is happening
 * now"; History is everything that has finished — delivered, and also declined or
 * cancelled, which the old exclusion-based query let through into Active.
 */

const order = (over: Partial<PartitionableOrder>) => ({
  status: 'preparing',
  delivery_status: null,
  rejection_reason: null,
  created_at: '2026-11-30T09:00:00.000Z',
  ...over,
})

const now = new Date('2026-11-30T09:30:00.000Z')

describe('isActiveOrder', () => {
  it('keeps the live kitchen states in Active', () => {
    for (const status of ['pending_approval', 'preparing', 'ready', 'dispatched']) {
      expect(isActiveOrder(order({ status }), now)).toBe(true)
    }
  })

  it('keeps a recently abandoned checkout in Active for the moment', () => {
    expect(isActiveOrder(order({ status: 'pending', created_at: '2026-11-30T09:20:00.000Z' }), now)).toBe(true)
  })

  it('drops a checkout abandoned more than an hour ago', () => {
    expect(isActiveOrder(order({ status: 'pending', created_at: '2026-11-30T08:00:00.000Z' }), now)).toBe(false)
  })

  it('never shows a delivered order as active', () => {
    expect(isActiveOrder(order({ status: 'delivered' }), now)).toBe(false)
    expect(isActiveOrder(order({ status: 'dispatched', delivery_status: 'delivered' }), now)).toBe(false)
  })

  it('never shows a declined order as active, even though its status is "cancelled"', () => {
    expect(isActiveOrder(order({ status: 'cancelled', rejection_reason: 'Sold out' }), now)).toBe(false)
  })

  it('never shows a plain cancellation as active', () => {
    expect(isActiveOrder(order({ status: 'cancelled', rejection_reason: null }), now)).toBe(false)
  })

  it('never shows an order carrying a rejection reason as active, whatever its status', () => {
    // A row that was declined on the way out is still finished, not live.
    expect(isActiveOrder(order({ status: 'preparing', rejection_reason: 'Kitchen closed' }), now)).toBe(false)
    expect(isActiveOrder(order({ status: 'dispatched', rejection_reason: 'Kitchen closed' }), now)).toBe(false)
  })

  it('treats a failed delivery as finished', () => {
    expect(isActiveOrder(order({ status: 'dispatched', delivery_status: 'failed' }), now)).toBe(false)
  })
})

describe('isTerminalOrder', () => {
  it('is the exact complement of Active', () => {
    const cases: Partial<PartitionableOrder>[] = [
      { status: 'pending_approval' }, { status: 'preparing' }, { status: 'ready' },
      { status: 'dispatched' }, { status: 'delivered' },
      { status: 'cancelled' }, { status: 'cancelled', rejection_reason: 'Sold out' },
      { status: 'dispatched', delivery_status: 'failed' },
      { status: 'pending', created_at: '2026-11-30T09:20:00.000Z' },
      { status: 'pending', created_at: '2026-11-30T07:00:00.000Z' },
    ]
    for (const c of cases) {
      const o = order(c)
      expect(isTerminalOrder(o, now)).toBe(!isActiveOrder(o, now))
    }
  })
})

describe('partitionOrders', () => {
  it('splits one mixed list with no order in both tabs and none lost', () => {
    const list = [
      order({ status: 'preparing' }),
      order({ status: 'delivered' }),
      order({ status: 'cancelled', rejection_reason: 'Sold out of wings' }),
      order({ status: 'pending_approval' }),
      order({ status: 'cancelled' }),
      order({ status: 'ready' }),
    ]
    const { active, history } = partitionOrders(list, now)

    expect(active.map((o) => o.status)).toEqual(['preparing', 'pending_approval', 'ready'])
    expect(history).toHaveLength(3)
    // Nothing appears twice, nothing disappears.
    expect(active.length + history.length).toBe(list.length)
  })

  it('keeps the order of the list it is given inside each tab', () => {
    const list = [
      order({ status: 'ready', created_at: '2026-11-30T09:10:00.000Z' }),
      order({ status: 'preparing', created_at: '2026-11-30T09:20:00.000Z' }),
      order({ status: 'delivered', created_at: '2026-11-30T09:30:00.000Z' }),
    ]
    const { active, history } = partitionOrders(list, now)
    expect(active.map((o) => o.created_at)).toEqual([
      '2026-11-30T09:10:00.000Z',
      '2026-11-30T09:20:00.000Z',
    ])
    expect(history.map((o) => o.created_at)).toEqual(['2026-11-30T09:30:00.000Z'])
  })

  it('gives two empty tabs for no orders', () => {
    expect(partitionOrders([], now)).toEqual({ active: [], history: [] })
  })
})
