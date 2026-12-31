import { supabaseAdmin } from '@/lib/supabase-admin'

export type AdjustResult =
  | { ok: true; balance: number; applied: number }
  | { ok: false; status: 400 | 409 | 500; error: string }

/**
 * A change to a customer's points made by staff. It moves profiles.loyalty_points, the balance
 * the customer sees and checkout spends, and adds the matching entry to their history.
 *
 * Both directions go through redeem_loyalty_points, which is atomic, never goes below zero and,
 * unlike adjust_loyalty, does not add a goodwill credit to the lifetime total that sets the tier.
 */
export async function adjustPoints(userId: string, delta: unknown, note?: unknown): Promise<AdjustResult> {
  if (typeof delta !== 'number' || !Number.isSafeInteger(delta) || delta === 0) {
    return { ok: false, status: 400, error: 'Enter a whole number of points.' }
  }
  try {
    // A customer who has never earned any may have no row yet.
    const created = await supabaseAdmin.from('profiles').upsert({ id: userId }, { onConflict: 'id', ignoreDuplicates: true })
    if (created.error) throw new Error(created.error.message)

    let applied = delta
    if (delta < 0) {
      const { data, error } = await supabaseAdmin.from('profiles').select('loyalty_points').eq('id', userId).maybeSingle()
      if (error) throw new Error(error.message)
      applied = -Math.min(-delta, data?.loyalty_points ?? 0)
      if (applied === 0) return { ok: false, status: 409, error: 'This customer has no points to deduct.' }
    }

    const moved = await supabaseAdmin.rpc('redeem_loyalty_points', { uid: userId, cost: -applied })
    if (moved.error) throw new Error(moved.error.message)
    if (moved.data === null) return { ok: false, status: 409, error: 'The balance has just changed. Please try again.' }

    const text = typeof note === 'string' ? note.trim() : ''
    const { error } = await supabaseAdmin.from('loyalty_transactions').insert({
      user_id: userId, points: applied, type: applied > 0 ? 'admin_credit' : 'admin_debit',
      note: text || (applied > 0 ? 'Points added by New Chicken Time' : 'Points removed by New Chicken Time'),
    })
    if (error) {
      const undone = await supabaseAdmin.rpc('redeem_loyalty_points', { uid: userId, cost: applied })
      if (undone.error || undone.data === null) console.error('Points moved without a history entry', userId, applied)
      throw new Error(error.message)
    }
    return { ok: true, balance: moved.data as number, applied }
  } catch (err) {
    console.error('Points could not be adjusted', userId, err)
    return { ok: false, status: 500, error: 'The points could not be saved. Please try again.' }
  }
}
