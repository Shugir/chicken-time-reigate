import { describe, it, expect } from 'vitest'
import { netOf, quoteRefund, refundBadge, summarise, type PastRefund, type RefundOrder } from './refund-math'

// 2 × £5.00 wings + 1 × £3.50 fries + £2.50 delivery = £16.00
const order: RefundOrder = {
  id: 'o1', status: 'delivered', total_amount: '16.00', delivery_fee: '2.50',
  order_items: [
    { id: 'wings', item_name: 'Wings', quantity: 2, unit_price: 5 },
    { id: 'fries', item_name: 'Fries', quantity: 1, unit_price: '3.50' },
  ],
}
const done = (over: Partial<PastRefund>): PastRefund => ({ amount_pence: 100, refund_type: 'custom', status: 'succeeded', ...over })

describe('full refund', () => {
  it('refunds the whole remaining balance', () => {
    expect(quoteRefund(order, [], { type: 'full' })).toEqual({ ok: true, amountPence: 1600, items: [] })
    expect(quoteRefund(order, [done({ amount_pence: 250 })], { type: 'full' })).toMatchObject({ amountPence: 1350 })
  })
  it('nothing left → refused', () => {
    expect(quoteRefund(order, [done({ amount_pence: 1600, refund_type: 'full' })], { type: 'full' }).ok).toBe(false)
  })
})

describe('refund by items', () => {
  it('uses the unit prices paid × quantity', () => {
    expect(quoteRefund(order, [], { type: 'items', items: [{ order_item_id: 'wings', quantity: 1 }, { order_item_id: 'fries', quantity: 1 }] }))
      .toEqual({ ok: true, amountPence: 850, items: [{ order_item_id: 'wings', quantity: 1 }, { order_item_id: 'fries', quantity: 1 }] })
  })
  it('scales to what was actually paid when a discount applied', () => {
    // Items £13.50 but the customer paid £10.25 for them (promo): ratio 1025/1350
    const discounted = { ...order, total_amount: 12.75 }
    expect(quoteRefund(discounted, [], { type: 'items', items: [{ order_item_id: 'wings', quantity: 2 }] })).toMatchObject({ amountPence: 759 })
  })
  it('cannot refund more of a line than was ordered or already refunded', () => {
    expect(quoteRefund(order, [], { type: 'items', items: [{ order_item_id: 'wings', quantity: 3 }] }).ok).toBe(false)
    const past = [done({ amount_pence: 500, refund_type: 'items', refunded_items_json: [{ order_item_id: 'wings', quantity: 2 }] })]
    expect(quoteRefund(order, past, { type: 'items', items: [{ order_item_id: 'wings', quantity: 1 }] })).toEqual({ ok: false, error: 'Only 0 × Wings left to refund.' })
  })
  it('rejects unknown items, zero quantities and empty selections', () => {
    expect(quoteRefund(order, [], { type: 'items', items: [{ order_item_id: 'nope', quantity: 1 }] }).ok).toBe(false)
    expect(quoteRefund(order, [], { type: 'items', items: [{ order_item_id: 'wings', quantity: 0 }] }).ok).toBe(false)
    expect(quoteRefund(order, [], { type: 'items', items: [] }).ok).toBe(false)
  })
})

describe('delivery fee only', () => {
  it('refunds exactly the stored fee, once', () => {
    expect(quoteRefund(order, [], { type: 'delivery' })).toMatchObject({ ok: true, amountPence: 250 })
    expect(quoteRefund(order, [done({ amount_pence: 250, refund_type: 'delivery' })], { type: 'delivery' }).ok).toBe(false)
  })
  it('collection orders (no fee) cannot use it', () => {
    expect(quoteRefund({ ...order, delivery_fee: null }, [], { type: 'delivery' }).ok).toBe(false)
  })
})

describe('custom amount', () => {
  it('a £2.50 goodwill credit', () => {
    expect(quoteRefund(order, [], { type: 'custom', amount_pence: 250 })).toMatchObject({ ok: true, amountPence: 250 })
  })
  it('blocks over-refunds, zero, negatives and fractions of a penny', () => {
    expect(quoteRefund(order, [done({ amount_pence: 1500 })], { type: 'custom', amount_pence: 101 })).toEqual({ ok: false, error: 'That is more than the £1.00 left to refund.' })
    expect(quoteRefund(order, [], { type: 'custom', amount_pence: 0 }).ok).toBe(false)
    expect(quoteRefund(order, [], { type: 'custom', amount_pence: -5 }).ok).toBe(false)
    expect(quoteRefund(order, [], { type: 'custom', amount_pence: 2.5 }).ok).toBe(false)
  })
  it('pending refunds hold their money; failed ones release it', () => {
    expect(summarise(order, [done({ amount_pence: 600, status: 'pending' })]).remainingPence).toBe(1000)
    expect(summarise(order, [done({ amount_pence: 600, status: 'failed' })]).remainingPence).toBe(1600)
  })
})

describe('eligibility', () => {
  it('abandoned checkouts and uncaptured holds never refund', () => {
    for (const status of ['pending', 'pending_approval']) {
      expect(quoteRefund({ ...order, status }, [], { type: 'full' }).ok).toBe(false)
    }
  })
  it('a cancelled order that was charged can be refunded', () => {
    expect(quoteRefund({ ...order, status: 'cancelled' }, [], { type: 'full' })).toMatchObject({ ok: true, amountPence: 1600 })
  })
  it('Stripe’s own refundable balance caps the refund (refunded outside the panel)', () => {
    expect(summarise(order, [], 600).remainingPence).toBe(600)
    expect(quoteRefund(order, [], { type: 'full' }, 600)).toMatchObject({ ok: true, amountPence: 600 })
    expect(quoteRefund(order, [], { type: 'full' }, 0).ok).toBe(false)
  })
})

describe('net revenue + badge', () => {
  it('deducts refunds', () => {
    expect(netOf({ total_amount: '16.00', refunded_amount: '2.50' })).toBe(13.5)
    expect(netOf({ total_amount: 16 })).toBe(16)
  })
  it('labels', () => {
    expect(refundBadge({ refund_status: 'full', refunded_amount: 16 })).toBe('Refunded')
    expect(refundBadge({ refund_status: 'partial', refunded_amount: '2.5' })).toBe('Partially refunded (£2.50)')
    expect(refundBadge({ refund_status: null })).toBeNull()
  })
})
