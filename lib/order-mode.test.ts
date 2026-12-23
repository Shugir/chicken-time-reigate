import { describe, expect, it } from 'vitest'
import {
  ORDER_MODES, effectiveOrderMode, isOrderMode, lockedNotice, orderModeRefusal, resolveFulfillment,
} from './order-mode'

describe('order modes', () => {
  it('knows exactly four', () => {
    expect(ORDER_MODES).toEqual(['both', 'delivery_only', 'collection_only', 'disabled'])
    for (const bad of ['BOTH', 'pickup_only', '', null, undefined, 1]) expect(isOrderMode(bad)).toBe(false)
  })

  it('keeps a shop paused by the older switch paused', () => {
    expect(effectiveOrderMode({ order_mode: 'delivery_only', is_accepting_orders: true })).toBe('delivery_only')
    expect(effectiveOrderMode({ order_mode: 'both', is_accepting_orders: false })).toBe('disabled')
    expect(effectiveOrderMode({})).toBe('both')
  })

  it.each([
    ['both', 'delivery', 'pickup', null],
    ['delivery_only', 'delivery', 'delivery', 'Delivery only right now'],
    ['collection_only', 'pickup', 'pickup', 'Collection only right now'],
  ] as const)('%s turns delivery into %s and pickup into %s', (mode, delivery, pickup, notice) => {
    expect(resolveFulfillment(mode, 'delivery')).toBe(delivery)
    expect(resolveFulfillment(mode, 'pickup')).toBe(pickup)
    expect(lockedNotice(mode)).toBe(notice)
  })

  it.each([
    ['both', 'delivery', null], ['both', 'pickup', null],
    ['delivery_only', 'delivery', null], ['delivery_only', 'pickup', /Collection is not available/],
    ['collection_only', 'delivery', /Delivery is not available/], ['collection_only', 'pickup', null],
    ['disabled', 'delivery', /paused/], ['disabled', 'pickup', /paused/],
    // A missing or made-up type is priced as a delivery, so it is refused as one.
    ['collection_only', undefined, /Delivery is not available/], ['collection_only', 'collection', /Delivery is not available/],
  ] as const)('%s with %s', (order_mode, type, error) => {
    const refusal = orderModeRefusal({ order_mode, is_accepting_orders: true }, type)
    if (error) expect(refusal).toMatchObject({ status: 400, body: { code: 'order_mode', error: expect.stringMatching(error) } })
    else expect(refusal).toBeNull()
  })

  it('refuses when the settings could not be read', () => {
    expect(orderModeRefusal(null, 'delivery')).toMatchObject({ status: 503 })
  })
})
