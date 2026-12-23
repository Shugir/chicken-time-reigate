// Points are worked out at checkout and stored on the order, then given here once the money
// is taken: at payment with auto-accept, otherwise when the kitchen accepts.

import { supabaseAdmin } from '@/lib/supabase-admin'

/**
 * Credits an order's points. Callers run it only for the update that moved the order on, and
 * an order that already has its earn row is skipped. Logs a failure and never throws.
 */
export async function awardOrderPoints(orderId: string): Promise<void> {
  try {
    const { data: order, error } = await supabaseAdmin
      .from('orders').select('user_id, points_earned').eq('id', orderId).maybeSingle()
    if (error) throw new Error(error.message)
    if (!order?.user_id || !(order.points_earned > 0)) return

    const { data: earned, error: ledgerError } = await supabaseAdmin
      .from('loyalty_transactions').select('id').eq('order_id', orderId).eq('type', 'earn').limit(1)
    if (ledgerError) throw new Error(ledgerError.message)
    if (earned?.length) return

    const { error: creditError } = await supabaseAdmin.rpc('adjust_loyalty', { uid: order.user_id, delta: order.points_earned })
    if (creditError) throw new Error(creditError.message)
    const { error: insertError } = await supabaseAdmin.from('loyalty_transactions').insert({
      user_id: order.user_id, order_id: orderId, points: order.points_earned, type: 'earn', note: 'Earned from order',
    })
    if (insertError) throw new Error(insertError.message)
  } catch (err) {
    console.error('Loyalty points could not be awarded', orderId, err)
  }
}
