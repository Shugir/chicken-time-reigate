import { NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { priceBasket, type CartItem, type PendingDeal } from '@/lib/checkout/price-basket'
import { quoteVoucher } from '@/lib/vouchers/checkout'
import { voucherPhoneKey } from '@/lib/vouchers/identity'
import { refusalResponse } from '@/lib/vouchers/refusals'

export const dynamic = 'force-dynamic'

const text = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() ? value : undefined)

/**
 * What a voucher would save on this basket, or exactly why it does not apply. Takes the
 * same fields as POST /api/checkout, reprices everything, and holds nothing: checkout runs
 * the same checks again. Refusals are 422 with a `reason`; 429 after 5 wrong codes.
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null)
  if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  if (!Array.isArray(body.items) || body.items.length === 0) {
    return NextResponse.json({ error: 'Your cart is empty.' }, { status: 400 })
  }
  const scheduledFor = text(body.scheduled_for)
  const fulfilmentAt = scheduledFor ? new Date(scheduledFor) : new Date()
  if (Number.isNaN(fulfilmentAt.getTime())) {
    return NextResponse.json({ error: 'Invalid scheduled time format' }, { status: 400 })
  }

  try {
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      { cookies: { getAll: () => request.cookies.getAll(), setAll: () => {} } },
    )
    const { data: { user } } = await supabase.auth.getUser()

    const orderType = body.order_type === 'pickup' ? 'pickup' : 'delivery'
    const basket = await priceBasket({
      items: body.items as CartItem[],
      deals: Array.isArray(body.deals) ? (body.deals as PendingDeal[]) : [],
      orderType,
      postcode: text(body.postcode) ?? text(body.delivery_postcode),
    })
    if (!basket.ok) return NextResponse.json({ error: basket.error }, { status: 400 })

    const result = await quoteVoucher({
      code: text(body.voucher_code), userId: user?.id ?? null,
      phoneKey: voucherPhoneKey(text(body.customer_phone)), headers: request.headers,
      basket: {
        subtotalPence: Math.round((basket.subtotal - basket.dealsDiscountValue) * 100),
        deliveryFeePence: basket.delivery.ok ? Math.round(basket.delivery.fee * 100) : null,
        orderType, deals: basket.voucherDeals, items: basket.voucherItems,
      },
      fulfilmentAt, promoCode: text(body.promo_code), rewardId: text(body.reward_promotion_id),
    })
    if (!result.ok) {
      const { body: refusal, init } = refusalResponse(result.refusal)
      return NextResponse.json(refusal, init)
    }
    return NextResponse.json({ valid: true, ...result.quote })
  } catch (err) {
    console.error('Voucher validation error:', err)
    return NextResponse.json({ error: 'Could not check that voucher. Please try again.' }, { status: 500 })
  }
}
