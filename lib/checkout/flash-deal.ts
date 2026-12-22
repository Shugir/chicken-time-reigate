// The flash deal (an AUTO_APPLY promotion) a basket earns. GET /api/auto-apply shows it and
// POST /api/checkout charges it from this one lookup, so the two can never disagree.

import { supabaseAdmin } from '@/lib/supabase-admin'
import { promoWindowError } from '@/lib/reward-checkout'

export interface FlashDeal {
  code: string | null
  /** Pounds off the food. */
  discount_amount: number
}

/**
 * The live flash deal worth the most on this food subtotal, or null. Only money-off deals
 * count: checkout has never honoured the free delivery and free item kinds.
 * Throws on a database fault, so nobody is charged full price for a discount they were shown.
 */
export async function loadFlashDeal(subtotal: number): Promise<FlashDeal | null> {
  const { data, error } = await supabaseAdmin
    .from('promotions')
    .select('code, discount_type, discount_value, min_order_amount, start_date, end_date')
    .eq('promo_type', 'AUTO_APPLY')
    .eq('is_active', true)
    .in('discount_type', ['percentage', 'flat'])
  if (error) throw error

  const pence = Math.round(subtotal * 100)
  let best: FlashDeal | null = null
  for (const promo of data ?? []) {
    if (promoWindowError(promo) || pence < Math.round(Number(promo.min_order_amount ?? 0) * 100)) continue
    const value = Number(promo.discount_value)
    const off = Math.min(pence, Math.round(promo.discount_type === 'percentage' ? (pence * value) / 100 : value * 100)) / 100
    if (off > (best?.discount_amount ?? 0)) best = { code: promo.code, discount_amount: off }
  }
  return best
}

/** What a typed promo code takes off, in pounds. An unusable code takes off nothing. */
export async function loadPromoDiscount(code: string | null | undefined, subtotal: number): Promise<number> {
  if (!code) return 0
  const { data: promo } = await supabaseAdmin
    .from('promotions')
    .select('*')
    .eq('code', code.trim().toUpperCase())
    .eq('is_active', true)
    // A typed code is a voucher only — REWARD codes are redeemed with points via reward_promotion_id.
    .eq('promo_type', 'VOUCHER')
    .maybeSingle()

  if (
    !promo || promoWindowError(promo)
    || (Number(promo.min_order_amount) > 0 && subtotal < Number(promo.min_order_amount))
  ) return 0
  return promo.discount_type === 'percentage'
    ? Math.round(subtotal * (Number(promo.discount_value) / 100) * 100) / 100
    : Math.min(Number(promo.discount_value), subtotal)
}

/**
 * The promo code and flash deal on a basket, which combine. A flash deal applies itself, so it
 * is looked up and never read from the request. A reward is the only discount an order may
 * carry, so it replaces the flash deal. Both are worked out on `shownFood`, the total the page
 * previews them on; `food` is what is left to pay after every deal saving.
 */
export async function loadPromotions(input: {
  shownFood: number; food: number; promoCode: string | null | undefined; hasReward: boolean
}): Promise<{ promoDiscount: number; flash: FlashDeal | null }> {
  const [promoDiscount, flash] = await Promise.all([
    loadPromoDiscount(input.promoCode, input.shownFood),
    input.hasReward ? null : loadFlashDeal(input.shownFood),
  ])
  const left = Math.max(0, Math.round((input.food - promoDiscount) * 100) / 100)
  const off = Math.min(flash?.discount_amount ?? 0, left)
  return { promoDiscount, flash: flash && off > 0 ? { ...flash, discount_amount: off } : null }
}
