// Points are worked out at checkout and stored on the order, then given here once the money
// is taken: at payment with auto-accept, otherwise when the kitchen accepts.
// A refund takes them back. A reward spent on a checkout nobody paid for is returned.

import { ABANDONED_STATUS } from '@/lib/admin/pipeline'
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

/**
 * Takes back the points a refund undoes: the refunded share of the food, since the delivery
 * fee earned none. Never more than the balance, so points already spent stay spent.
 *
 * Safe to repeat, and for refunds handled at the same moment: the database works out what is
 * still owed and takes it with the order locked. Logs a failure and never throws: the customer
 * has their money by now. False means it did not finish.
 */
export async function takeBackPoints(orderId: string, refundId: string): Promise<boolean> {
  try {
    const { error } = await supabaseAdmin.rpc('take_back_refund_points', { p_order_id: orderId, p_refund_id: refundId })
    if (error) throw new Error(error.message)
    return true
  } catch (err) {
    console.error('Loyalty points could not be taken back', orderId, refundId, err)
    return false
  }
}

/**
 * Undoes takeBackPoints for a refund that failed after it was recorded: the customer never got
 * the money. Safe to repeat: whoever removes the ledger row returns its points. False means it
 * did not finish and the caller should have it retried.
 */
export async function giveBackPoints(refundId: string): Promise<boolean> {
  try {
    const { data, error } = await supabaseAdmin
      .from('loyalty_transactions').delete().eq('id', refundId).eq('type', 'admin_debit').select('*')
    if (error) throw new Error(error.message)
    const taken = data?.[0]
    if (!taken) return true

    // Not adjust_loyalty: that would also add these to the lifetime total.
    const { error: creditError } = await supabaseAdmin.rpc('redeem_loyalty_points', { uid: taken.user_id, cost: taken.points })
    if (creditError) {
      await supabaseAdmin.from('loyalty_transactions').insert(taken)
      throw new Error(creditError.message)
    }
    return true
  } catch (err) {
    console.error('Loyalty points could not be given back', refundId, err)
    return false
  }
}

/**
 * Gives back the reward spent on an order that was never paid for: its points, and the right
 * to redeem it again. An order that has been paid is left alone.
 *
 * Safe to repeat: the ledger row takes the order's own id, so the points return once. False
 * means it did not finish and the caller should have it retried.
 */
export async function returnReward(orderId: string): Promise<boolean> {
  try {
    const { data: spent, error } = await supabaseAdmin
      .from('loyalty_transactions').select('user_id, points').eq('order_id', orderId).eq('type', 'reward_redeem').maybeSingle()
    if (error) throw new Error(error.message)
    if (!spent) return true

    const { data: order, error: orderError } = await supabaseAdmin
      .from('orders').select('status').eq('id', orderId).maybeSingle()
    if (orderError) throw new Error(orderError.message)
    if (order?.status !== ABANDONED_STATUS) return true

    const points = -spent.points
    if (points > 0) {
      const { error: insertError } = await supabaseAdmin.from('loyalty_transactions').insert({
        id: orderId, user_id: spent.user_id, order_id: orderId, points, type: 'admin_credit', note: 'Reward returned: order not paid',
      })
      if (insertError && insertError.code !== '23505') throw new Error(insertError.message)
      if (!insertError) {
        // The reverse of the debit in redeem_reward. adjust_loyalty would also add these to
        // the lifetime total and could raise the customer's tier.
        const { error: creditError } = await supabaseAdmin.rpc('redeem_loyalty_points', { uid: spent.user_id, cost: -points })
        if (creditError) {
          await supabaseAdmin.from('loyalty_transactions').delete().eq('id', orderId)
          throw new Error(creditError.message)
        }
      }
    }

    // redeem_reward refuses a reward that has a used row. One that cost nothing had been
    // unlocked and paid for earlier, so it goes back to unlocked.
    const rewards = supabaseAdmin.from('unlocked_rewards')
    const { error: rewardError } = await (points > 0
      ? rewards.delete().eq('order_id', orderId)
      : rewards.update({ used_at: null, order_id: null }).eq('order_id', orderId))
    if (rewardError) throw new Error(rewardError.message)
    return true
  } catch (err) {
    console.error('Reward could not be returned', orderId, err)
    return false
  }
}
