import { supabaseAdmin } from '@/lib/supabase-admin'
import type { LoyaltyRates } from './rates'

/** The rates in force: the newest row. Null when they could not be read, which is logged. */
export async function loadLoyaltyRates(): Promise<LoyaltyRates | null> {
  const { data, error } = await supabaseAdmin
    .from('loyalty_rates').select('points_per_pound_earned, points_per_pound_spent')
    .order('id', { ascending: false }).limit(1).maybeSingle()
  if (error || !data) {
    console.error('Loyalty rates could not be read', error?.message ?? 'no row')
    return null
  }
  return data
}
