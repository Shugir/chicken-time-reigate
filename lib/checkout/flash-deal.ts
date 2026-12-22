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
