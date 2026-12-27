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
 * Safe to repeat. It works from what is still owed for the order, and the ledger row takes
 * the refund's own id, so one refund can never be charged twice. Logs a failure and never
 * throws: the customer has their money by now. False means it did not finish.
 */
export async function takeBackPoints(orderId: string, refundId: string): Promise<boolean> {
  try {
    const [order, refunds, ledger] = await Promise.all([
      supabaseAdmin.from('orders').select('total_amount, delivery_fee').eq('id', orderId).maybeSingle(),
      supabaseAdmin.from('refunds').select('amount_pence, refund_type').eq('order_id', orderId).eq('status', 'succeeded'),
      supabaseAdmin.from('loyalty_transactions').select('user_id, points, type').eq('order_id', orderId),
    ])
    const failed = order.error ?? refunds.error ?? ledger.error
    if (failed) throw new Error(failed.message)

    const rows = ledger.data ?? []
    const userId = rows.find((r) => r.type === 'earn')?.user_id
    if (!order.data || !userId) return true
    const sum = (type: string) => rows.filter((r) => r.type === type).reduce((s, r) => s + r.points, 0)

    const foodPence = Math.round((Number(order.data.total_amount) - Number(order.data.delivery_fee ?? 0)) * 100)
    const refundedPence = (refunds.data ?? []).filter((r) => r.refund_type !== 'delivery').reduce((s, r) => s + r.amount_pence, 0)
    if (refundedPence === 0) return true
    const undone = refundedPence >= foodPence ? sum('earn') : Math.floor((sum('earn') * refundedPence) / foodPence)

    const { data: profile, error: profileError } = await supabaseAdmin
      .from('profiles').select('loyalty_points').eq('id', userId).maybeSingle()
    if (profileError) throw new Error(profileError.message)
    const points = Math.min(undone + sum('admin_debit'), profile?.loyalty_points ?? 0)
    if (points <= 0) return true

    const { error: insertError } = await supabaseAdmin.from('loyalty_transactions').insert({
      id: refundId, user_id: userId, order_id: orderId, points: -points, type: 'admin_debit', note: 'Order refunded',
    })
    if (insertError?.code === '23505') return true // this refund's points are already taken
    if (insertError) throw new Error(insertError.message)

    const { error: debitError } = await supabaseAdmin.rpc('adjust_loyalty', { uid: userId, delta: -points })
    if (debitError) {
      await supabaseAdmin.from('loyalty_transactions').delete().eq('id', refundId)
      throw new Error(debitError.message)
    }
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
