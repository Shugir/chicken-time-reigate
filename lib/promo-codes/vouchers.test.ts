import { describe, it, expect } from 'vitest'
import { isCustomerVoucher, type PromotionRow } from './vouchers'

function promo(over: Partial<PromotionRow> = {}): PromotionRow {
  return {
    code: 'PATTU2026',
    promo_type: 'VOUCHER',
    discount_type: 'percentage',
    discount_value: 10,
    min_order_amount: 0,
    ...over,
  }
}

describe('isCustomerVoucher', () => {
  it('keeps a real voucher with a code', () => {
    expect(isCustomerVoucher(promo())).toBe(true)
  })

  it('drops an auto-applied promotion, which has no code by design', () => {
    expect(isCustomerVoucher(promo({ code: '', promo_type: 'AUTO_APPLY' }))).toBe(false)
  })

  it('drops a loyalty reward, which is claimed with points, not a code', () => {
    expect(isCustomerVoucher(promo({ code: null, promo_type: 'REWARD' }))).toBe(false)
  })

  it('drops a voucher row whose code was cleared, rather than showing a blank offer', () => {
    expect(isCustomerVoucher(promo({ code: '   ' }))).toBe(false)
  })

  it('trims surrounding space so the code copies cleanly', () => {
    const row = promo({ code: '  PATTU2026 ' })
    expect(isCustomerVoucher(row)).toBe(true)
  })
})
