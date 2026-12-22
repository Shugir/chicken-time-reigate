import { describe, it, expect } from 'vitest'
import { checkoutTotal } from './checkout-total'

/**
 * The displayed subtotal (summary.displaySubtotal) is already net of the deal price:
 * a VARIETY BUCKETS 8PCS card shows £34.99, not the £107.57 of menu prices inside it.
 * The deal saving is a *note* ("You're saving £72.58"), never a second subtraction.
 */
describe('checkoutTotal', () => {
  const base = {
    displaySubtotal: 34.99,
    dealsSaving: 72.58,
    promoDiscount: 0,
    autoDiscount: 0,
    rewardDiscount: 0,
    deliveryFee: 0,
  }

  it('does not subtract the deal saving a second time', () => {
    expect(checkoutTotal(base)).toBe(34.99)
  })

  it('adds delivery on top of the deal price', () => {
    expect(checkoutTotal({ ...base, deliveryFee: 2.99 })).toBe(37.98)
  })

  it('adds paid extras, which the deal price already excludes', () => {
    // £34.99 deal + £3.20 of extras = £38.19
    expect(checkoutTotal({ ...base, displaySubtotal: 38.19 })).toBe(38.19)
  })

  it('subtracts a promo code once, from the deal price', () => {
    expect(checkoutTotal({ ...base, promoDiscount: 5 })).toBe(29.99)
  })

  it('stacks promo, auto and reward discounts once each', () => {
    expect(checkoutTotal({ ...base, promoDiscount: 5, autoDiscount: 2, rewardDiscount: 3 })).toBe(24.99)
  })

  it('takes a voucher off once', () => {
    expect(checkoutTotal({ ...base, deliveryFee: 3, voucherDiscount: 5 })).toBe(32.99)
  })

  it('never returns a negative total', () => {
    expect(checkoutTotal({ ...base, promoDiscount: 50 })).toBe(0)
  })

  it('rounds to pennies so the shown total matches the payload', () => {
    expect(checkoutTotal({ ...base, deliveryFee: 1.005 })).toBe(36)
  })
})
