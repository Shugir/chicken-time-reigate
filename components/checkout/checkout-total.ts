// The one canonical rule for what the customer is charged.
//
// `displaySubtotal` is already net of every deal price: a VARIETY BUCKETS 8PCS card
// shows £34.99, not the £107.57 of menu prices inside it. The deal saving is therefore
// a note ("You're saving £72.58"), never a second subtraction — doing both is what
// produced a £11.84 total against a £34.99 deal.
export interface CheckoutTotalInput {
  /** Sale price of everything in the cart, deals already priced down. */
  displaySubtotal: number
  /** What the deals saved, for display only. Never subtracted. */
  dealsSaving: number
  promoDiscount: number
  autoDiscount: number
  rewardDiscount: number
  /** Off the food or the delivery fee, whichever the voucher is for. */
  voucherDiscount?: number
  deliveryFee: number
}

const round2 = (n: number) => Math.round(n * 100) / 100

export function checkoutTotal(input: CheckoutTotalInput): number {
  const discounts = input.promoDiscount + input.autoDiscount + input.rewardDiscount + (input.voucherDiscount ?? 0)
  return round2(Math.max(0, input.displaySubtotal - discounts + input.deliveryFee))
}
