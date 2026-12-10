import { supabaseAdmin } from '@/lib/supabase-admin'
import { rowToBooster, type PriceBooster } from './price-booster'

/**
 * The enabled booster, or null. Errors (including the table not existing yet) mean
 * base prices: display and checkout both read through here, so they stay in step.
 */
export async function loadActiveBooster(): Promise<PriceBooster | null> {
  const { data, error } = await supabaseAdmin
    .from('price_boosters')
    .select('*')
    .eq('enabled', true)
    .maybeSingle()
  if (error) {
    console.error('Price booster load failed:', error.message)
    return null
  }
  return data ? rowToBooster(data) : null
}
