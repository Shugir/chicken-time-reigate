// Which promotions are vouchers a customer types at checkout.
//
// `promotions` holds three kinds. AUTO_APPLY and REWARD promotions have no code by
// design, so they must never reach the account's Offers tab: they render there as
// blank cards, and two of them collide on the empty React key. Only a real VOUCHER
// with a code is an offer.

export interface PromotionRow {
  code: string | null
  promo_type: string
  discount_type: string
  discount_value: number
  min_order_amount: number
}

export function isCustomerVoucher(promo: PromotionRow): boolean {
  return promo.promo_type === 'VOUCHER' && Boolean(promo.code?.trim())
}

/** The customer-facing list, codes trimmed so "Copy" yields something that works. */
export function toCustomerVouchers(promos: PromotionRow[]): PromotionRow[] {
  return promos
    .filter(isCustomerVoucher)
    .map((promo) => ({ ...promo, code: promo.code?.trim() ?? null }))
}
