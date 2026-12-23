// One customer email per order: "Order Confirmed", sent the moment the order is
// accepted. Normally that is the kitchen pressing Accept. When the shop runs with
// auto-accept, payment moves the order straight to accepted, so the paid
// transition sends it instead. Nothing is sent at checkout or for later steps.

import { after } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { sendOrderConfirmedEmail } from '@/lib/email'
import { buildOrderReceipt, type ReceiptOrderRow, type ReceiptSources } from '@/lib/orders/email-receipt'
import { rewardBenefitLabel, rewardTitle } from '@/lib/loyalty-wallet'
import { applyPaidTransition, type LocalDevFallback, type PaidSession } from '@/lib/kitchen/webhook-transition'
import { ACCEPTED_STATUS } from '@/lib/kitchen/accept'
import { awardOrderPoints } from '@/lib/loyalty/award'
import { recordStripeFee } from '@/lib/reports/stripe-fees'
import { notifyStaffNewOrder, schedulePush } from '@/lib/pwa/web-push'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export interface ConfirmationOrderRow extends ReceiptOrderRow {
  id: string
  customer_name: string | null
  customer_email: string | null
  delivery_address: string | null
}

/** The receipt address typed at checkout, if it looks like an email. */
export function receiptAddressOf(order: Pick<ConfirmationOrderRow, 'customer_email'>): string | null {
  const email = order.customer_email?.trim()
  return email && EMAIL_RE.test(email) ? email : null
}

/**
 * What the discounts on an order were called. A failed read is logged and left out: the
 * receipt still adds up without the names, and the email must not be lost over one.
 */
async function loadReceiptSources(order: ConfirmationOrderRow): Promise<ReceiptSources> {
  const [redemptions, unlocked, promotion] = await Promise.all([
    supabaseAdmin.from('voucher_redemptions')
      .select('state, discount_pence, vouchers(code, voucher_campaigns(customer_title, offer_type))').eq('order_id', order.id),
    // One reward per order, enforced at checkout.
    order.points_redeemed
      ? supabaseAdmin.from('unlocked_rewards').select('promotions(code, discount_type, discount_value)').eq('order_id', order.id).maybeSingle()
      : null,
    Number(order.discount_applied) > 0 && order.promo_code_used
      ? supabaseAdmin.from('promotions').select('promo_type, discount_type, discount_value').eq('code', order.promo_code_used).maybeSingle()
      : null,
  ])
  for (const { error } of [redemptions, unlocked, promotion].filter((r) => r !== null)) {
    if (error) console.error('Order confirmation email: discount details missing', order.id, error)
  }

  type Redemption = {
    state: string; discount_pence: number
    vouchers: { code: string; voucher_campaigns: { customer_title: string; offer_type: string } }
  }
  const reward = (unlocked?.data as unknown as { promotions: { code: string | null; discount_type: string; discount_value: number } } | null)?.promotions
  return {
    vouchers: ((redemptions.data ?? []) as unknown as Redemption[])
      .filter((r) => r.state === 'reserved' || r.state === 'redeemed')
      .map(({ discount_pence, vouchers: { code, voucher_campaigns: campaign } }) => ({
        code, title: campaign.customer_title, pence: discount_pence, delivery: campaign.offer_type === 'free_delivery',
      })),
    promo: promotion?.data ?? null,
    reward: reward
      ? { title: rewardTitle(reward.code, rewardBenefitLabel(reward.discount_type, reward.discount_value, null)), discount_type: reward.discount_type }
      : null,
  }
}

/**
 * Loads the order and emails the receipt address typed at checkout, falling back
 * to the account email for signed-in customers.
 */
export async function sendOrderConfirmation(orderId: string, userId: string | null): Promise<void> {
  const { data: order, error } = await supabaseAdmin
    .from('orders')
    .select(`id, customer_name, customer_email, total_amount, delivery_address, delivery_fee, order_type,
      promo_code_used, discount_applied, points_redeemed, applied_deals,
      order_items(id, item_name, quantity, unit_price, extras, removals, spicy_level, additions, notes, deal_id, deal_instance, deal_unit_price)`)
    .eq('id', orderId)
    .maybeSingle<ConfirmationOrderRow>()
  if (error || !order) {
    console.error('Order confirmation email: could not load order', orderId, error)
    return
  }
  let email = receiptAddressOf(order)
  if (!email && userId) {
    const { data } = await supabaseAdmin.auth.admin.getUserById(userId)
    email = data.user?.email ?? null
  }
  await sendOrderConfirmedEmail({
    id: order.id,
    customer_name: order.customer_name,
    total_amount: Number(order.total_amount),
    delivery_address: order.delivery_address,
    receipt: buildOrderReceipt(order, await loadReceiptSources(order)),
  }, email)
}

/**
 * Applies the paid transition (only while the order is still `pending`). The
 * webhook and the redirect confirmation both call this; only the call whose update
 * actually changed the row may send, and only when the order skipped the kitchen's
 * Accept step. after() keeps the serverless function alive until the send finishes.
 *
 * False means the order could not be saved and the caller should have it retried. An order
 * that had already moved on is not a failure.
 */
export async function markPaid(
  session: PaidSession,
  options: { fallback?: LocalDevFallback; authorised?: boolean } = {},
): Promise<boolean> {
  type Flipped = {
    id: string; user_id: string | null; status: string; stripe_payment_intent_id: string | null
    total_amount?: number | string | null; order_type?: string | null
  }
  let flipped: Flipped | null = null
  let saved = true
  await applyPaidTransition(
    session,
    async (orderId, update) => {
      const { data, error } = await supabaseAdmin
        .from('orders')
        .update(update)
        .eq('id', orderId)
        .eq('status', 'pending')
        .select('id, user_id, status, stripe_payment_intent_id, total_amount, order_type')
      if (error) {
        console.error('Paid transition failed', orderId, error)
        saved = false
      }
      flipped = data?.[0] ?? null
    },
    options,
  )
  const moved = flipped as Flipped | null
  // Staff push alert for the new paid order. Fire-and-forget after the response: a push
  // failure or missing VAPID key can never touch payment confirmation.
  if (moved) {
    const paidOrder = moved
    schedulePush(() => notifyStaffNewOrder(paidOrder))
  }
  if (moved?.status === ACCEPTED_STATUS) {
    after(() => sendOrderConfirmation(moved.id, moved.user_id))
    // Auto-capture took the money at checkout: record the real Stripe fee, never blocking.
    after(() => recordStripeFee(moved.id, moved.stripe_payment_intent_id))
    after(() => awardOrderPoints(moved.id))
  }
  return saved
}
