// What the voucher routes read from a request: who is asking, and the basket they have.

import { createServerClient } from '@supabase/ssr'
import type { User } from '@supabase/supabase-js'
import { NextResponse, type NextRequest } from 'next/server'
import { orderModeRefusal } from '@/lib/order-mode'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { priceBasket, type CartItem, type PendingDeal } from '@/lib/checkout/price-basket'
import { loadPromotions } from '@/lib/checkout/flash-deal'
import { chosenVouchersOf, type VoucherQuoteInput } from './checkout'
import type { ChosenVoucher } from './session'
import { voucherPhoneKey } from './identity'

const text = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() ? value : undefined)

/** The signed-in customer, verified by the auth server, or null. */
export async function voucherUser(request: NextRequest): Promise<User | null> {
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { cookies: { getAll: () => request.cookies.getAll(), setAll: () => {} } },
  )
  const { data: { user } } = await supabase.auth.getUser()
  return user
}

/** The same fields as POST /api/checkout, repriced from the database. */
export async function readVoucherBasket(
  request: NextRequest,
): Promise<{ ok: true; input: VoucherQuoteInput; vouchers: ChosenVoucher[]; several: boolean } | { ok: false; response: NextResponse }> {
  const bad = (error: string) => ({ ok: false as const, response: NextResponse.json({ error }, { status: 400 }) })
  const body = await request.json().catch(() => null)
  if (!body || typeof body !== 'object') return bad('Invalid request')
  if (!Array.isArray(body.items) || body.items.length === 0) return bad('Your cart is empty.')
  const scheduledFor = text(body.scheduled_for)
  const fulfilmentAt = scheduledFor ? new Date(scheduledFor) : new Date()
  if (Number.isNaN(fulfilmentAt.getTime())) return bad('Invalid scheduled time format')

  const orderType = body.order_type === 'pickup' ? 'pickup' : 'delivery'
  const [user, { data: settings }] = await Promise.all([
    voucherUser(request),
    supabaseAdmin.from('store_settings').select('order_mode, is_accepting_orders').eq('id', 1).single(),
  ])
  const refusal = orderModeRefusal(settings, orderType)
  if (refusal) return { ok: false, response: NextResponse.json(refusal.body, { status: refusal.status }) }

  const basket = await priceBasket({
    items: body.items as CartItem[],
    deals: Array.isArray(body.deals) ? (body.deals as PendingDeal[]) : [],
    orderType,
    postcode: text(body.postcode) ?? text(body.delivery_postcode),
  })
  if (!basket.ok) {
    const { error, code, deals } = basket
    return { ok: false, response: NextResponse.json({ error, code, deals }, { status: code ? 409 : 400 }) }
  }

  const promoCode = text(body.promo_code)
  const rewardId = text(body.reward_promotion_id)
  const food = basket.subtotal - basket.dealsDiscountValue
  const { promoDiscount, flash } = await loadPromotions({ food, promoCode, hasReward: Boolean(rewardId) })

  return {
    ok: true,
    vouchers: chosenVouchersOf(body),
    /** Sent as a list, so answered as one. */
    several: Array.isArray(body.vouchers),
    input: {
      userId: user?.id ?? null,
      phoneKey: voucherPhoneKey(text(body.customer_phone)), headers: request.headers,
      basket: {
        subtotalPence: Math.round(food * 100),
        deliveryFeePence: basket.delivery.ok ? Math.round(basket.delivery.fee * 100) : null,
        orderType, deals: basket.voucherDeals, items: basket.voucherItems,
      },
      fulfilmentAt, promoCode, rewardId,
      otherDiscountPence: Math.round((promoDiscount + (flash?.discount_amount ?? 0)) * 100),
    },
  }
}
