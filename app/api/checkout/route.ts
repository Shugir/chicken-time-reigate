import { NextRequest, NextResponse } from 'next/server'
import Stripe from 'stripe'
import { createServerClient } from '@supabase/ssr'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { orderModeRefusal } from '@/lib/order-mode'
import { checkStoreStatus, BusinessHours, Holiday } from '@/lib/store-status'
import { validateScheduledFor } from '@/lib/utils/schedule-utils'
import { REWARD_ERRORS } from '@/lib/reward-checkout'
import { formatExtra } from '@/lib/order-modifiers'
import { priceBasket, type CartItem } from '@/lib/checkout/price-basket'
import { loadPromotions } from '@/lib/checkout/flash-deal'
import { saveCheckoutAddressSafely } from '@/lib/account/checkout-address-save'
import { getStaffUser } from '@/lib/maintenance/staff'
import { voucherAddressKey, voucherPhoneKey } from '@/lib/vouchers/identity'
import { isOrderingSuspended, ORDERING_SUSPENDED_MESSAGE } from '@/lib/customers/suspension'
import { formatVoucherCode } from '@/lib/vouchers/code'
import { refusalResponse } from '@/lib/vouchers/refusals'
import { releaseVoucher, VOUCHER_METADATA_KEY } from '@/lib/vouchers/lifecycle'
import { returnReward } from '@/lib/loyalty/award'
import { DEFAULT_LOYALTY_RATES, pointsEarnedFor } from '@/lib/loyalty/rates'
import { loadLoyaltyRates } from '@/lib/loyalty/rates-server'
import { chosenVouchersOf, holdVouchers, quoteVouchers, VOUCHER_SESSION_MINUTES, type VoucherQuote } from '@/lib/vouchers/checkout'

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, {
  apiVersion: '2026-05-27.dahlia',
})

// order_items has no discount-source column, so the free line is marked with the
// per-line note the kitchen screen and the printed ticket already render. That
// plus unit_price 0 and the unlocked_rewards/loyalty_transactions rows is the
// full "why is this free" trail — no migration needed.
const FREE_ITEM_NOTE = 'Free reward item'

export async function POST(request: NextRequest) {
  // The order whose vouchers are on hold, until a payment page exists to settle it.
  let heldOrderId: string | null = null
  let rewardOrderId: string | null = null
  try {
    // Detect logged-in user to link order to their account
    const supabaseClient = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          getAll() { return request.cookies.getAll() },
          setAll() {},
        },
      },
    )
    const { data: { user: authUser } } = await supabaseClient.auth.getUser()
    const userId = authUser?.id ?? null

    // Parse body and fetch store settings concurrently
    const [bodyRaw, { data: storeSettings }] = await Promise.all([
      request.json() as Promise<{
        items: CartItem[]
        delivery_fee?: number
        postcode?: string
        promo_code?: string | null
        reward_promotion_id?: string | null
        /** Additive: 12-digit vouchers, and how the customer came by each. */
        vouchers?: { code: string; source?: string }[]
        /** The same for one voucher, from pages loaded before an order could take several. */
        voucher_code?: string | null
        voucher_source?: string | null
        customer_name?: string
        customer_phone?: string
        customer_email?: string
        delivery_address?: string
        delivery_postcode?: string
        customer_notes?: string | null
        order_type?: string
        scheduled_for?: string | null
        /** The cart's deal lines, for display and the box price. Never used for pricing. */
        deals?: { deal_id: string; name: string; price: number; qty: number }[]
        /** Additive: false skips saving this order's address to the customer's book. */
        saveAddress?: boolean
      }>,
      supabaseAdmin
        .from('store_settings')
        .select('is_accepting_orders, order_mode, business_hours, holidays, auto_accept_orders, maintenance_mode')
        .eq('id', 1)
        .single(),
    ])

    // Maintenance guard: an already-open checkout tab must not be able to submit while
    // the shop is closed. proxy.ts rewrites customer traffic before it reaches here, but
    // a tab opened earlier, a retried request or a direct POST would bypass that, so the
    // rule is enforced at the boundary too. Staff keep the ability to test checkout.
    if (storeSettings?.maintenance_mode === true) {
      const isStaff = authUser?.email ? await getStaffUser(authUser.email) : false
      if (!isStaff) {
        return NextResponse.json(
          { error: 'maintenance_mode', message: 'Store is currently under maintenance.' },
          { status: 503 },
        )
      }
    }

    // `delivery_fee` and the per-line prices in the body are never used: amounts are recomputed below.
    const { items: rawItems, postcode, promo_code, reward_promotion_id, customer_name, customer_phone, customer_email, delivery_address, delivery_postcode, customer_notes, order_type, scheduled_for } = bodyRaw
    // The deals the page showed. Only checked against the database, never charged from.
    const pendingDeals = Array.isArray(bodyRaw.deals) ? bodyRaw.deals : []

    // An account staff have suspended, or its email used as a guest. The message does not say why:
    // a guest may have typed somebody else's email.
    if (await isOrderingSuspended(userId, customer_email)) {
      return NextResponse.json({ error: ORDERING_SUSPENDED_MESSAGE }, { status: 403 })
    }

    // Store status guard
    // Delivery, collection or everything switched off (scheduled orders included)
    const refusal = orderModeRefusal(storeSettings, order_type)
    if (refusal) return NextResponse.json(refusal.body, { status: refusal.status })
    if (storeSettings) {
      // ASAP orders: also check current hours + holidays
      // Scheduled orders: validated against their target day below
      if (!scheduled_for) {
        const status = checkStoreStatus(
          true,
          storeSettings.business_hours as BusinessHours | null,
          storeSettings.holidays as Holiday[] | null,
        )
        if (!status.isOpen) {
          const msg = ['Store is currently closed.', status.closedUntil].filter(Boolean).join(' ')
          return NextResponse.json({ error: msg }, { status: 400 })
        }
      }
    }

    // Validate scheduled time against actual DB hours for the target day
    if (scheduled_for) {
      const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/
      if (!ISO_RE.test(scheduled_for)) {
        return NextResponse.json({ error: 'Invalid scheduled time format' }, { status: 400 })
      }
      const scheduledDate = new Date(scheduled_for)
      if (scheduledDate.getTime() > Date.now() + 7 * 24 * 60 * 60 * 1000) {
        return NextResponse.json({ error: 'Cannot schedule more than 7 days in advance' }, { status: 400 })
      }
      // Hours, holidays and overnight shifts for the target time, in UK time
      const scheduleValidation = validateScheduledFor(
        scheduled_for,
        new Date(),
        (storeSettings?.business_hours as BusinessHours | null) ?? null,
        storeSettings?.holidays as Holiday[] | null,
      )
      if (!scheduleValidation.valid) {
        return NextResponse.json({ error: scheduleValidation.error }, { status: 400 })
      }
    }
    if (!Array.isArray(rawItems) || rawItems.length === 0) {
      return NextResponse.json({ error: 'Your cart is empty.' }, { status: 400 })
    }

    // Every charged amount comes from the database, not the request body.
    const basket = await priceBasket({
      items: rawItems, deals: pendingDeals, orderType: order_type, postcode: postcode ?? delivery_postcode,
    })
    if (!basket.ok) {
      const { error, code, deals } = basket
      return NextResponse.json({ error, code, deals }, { status: code ? 409 : 400 })
    }
    const { items, subtotal, dealsDiscountValue, appliedDeals, delivery: serverDeliveryFee } = basket
    if (!serverDeliveryFee.ok) {
      return NextResponse.json({ error: serverDeliveryFee.error }, { status: 400 })
    }

    const origin = request.headers.get('origin') || 'http://localhost:3000'

    // A catalog reward is fully exclusive: it is the only discount source an
    // order may carry. Enforced here because the client can only hide the other
    // inputs, and because the deals engine applies itself from cart contents
    // with no request field to omit — a cart that already earns a bundle deal
    // is rejected rather than silently overridden, so a customer never spends
    // points on a reward that replaced a discount they were already getting.
    let rewardDiscountValue = 0
    let rewardFreeDelivery = false
    let rewardFreeItem: { id: string; name: string } | null = null
    if (reward_promotion_id) {
      if (!userId) {
        return NextResponse.json({ error: 'Sign in to redeem a reward' }, { status: 401 })
      }
      if (promo_code) {
        return NextResponse.json(
          { error: 'A reward and a promo code cannot be used on the same order' },
          { status: 400 },
        )
      }
      if (dealsDiscountValue > 0) {
        return NextResponse.json(
          { error: 'A bundle deal already applies to this cart — remove the reward or change your items' },
          { status: 400 },
        )
      }

      // Fast-fail read that also prices the benefit, because the total has to be
      // final before the order row and the Stripe coupon exist. The authoritative
      // charge is the redeem_reward RPC after the insert, which re-checks every
      // condition under a row lock. min_order_amount is checked only here — the
      // RPC reports it but does not enforce it, and points must not be spent on a
      // reward this cart cannot legally apply.
      const { data: reward } = await supabaseAdmin
        .from('promotions')
        .select('discount_type, discount_value, min_order_amount, reward_config')
        .eq('id', reward_promotion_id)
        .eq('promo_type', 'REWARD')
        .maybeSingle()

      if (!reward) {
        return NextResponse.json({ error: REWARD_ERRORS.LY001 }, { status: 400 })
      }
      const minOrder = Number(reward.min_order_amount)
      if (subtotal < minOrder) {
        return NextResponse.json(
          { error: `This reward needs a minimum order of £${minOrder.toFixed(2)}` },
          { status: 400 },
        )
      }
      if (reward.discount_type === 'free_delivery') {
        rewardFreeDelivery = true
      } else if (reward.discount_type === 'percentage') {
        rewardDiscountValue = Math.round(subtotal * (Number(reward.discount_value) / 100) * 100) / 100
      } else if (reward.discount_type === 'flat') {
        rewardDiscountValue = Math.min(Number(reward.discount_value), subtotal)
      } else if (reward.discount_type === 'free_item') {
        // 'free_item' carries no discount — it adds a £0 line item instead.
        // The item is resolved and availability-checked here, before the
        // redeem_reward RPC, because that RPC commits the point spend: a reward
        // pointing at an item the admin has since withdrawn must be refused
        // while refusing is still free.
        const menuItemId = (reward.reward_config as { menu_item_id?: string } | null)?.menu_item_id
        if (!menuItemId) {
          return NextResponse.json({ error: REWARD_ERRORS.LY008 }, { status: 400 })
        }
        const { data: freeItem } = await supabaseAdmin
          .from('menu_items')
          .select('id, name, is_available')
          .eq('id', menuItemId)
          .maybeSingle()

        if (!freeItem || !freeItem.is_available) {
          return NextResponse.json(
            { error: 'The free item for this reward is currently unavailable' },
            { status: 400 },
          )
        }
        rewardFreeItem = { id: freeItem.id, name: freeItem.name }
      }
    }
    let effectiveDeliveryFee = rewardFreeDelivery ? 0 : serverDeliveryFee.fee

    const { promoDiscount: discountAmount, flash } = await loadPromotions({
      food: subtotal - dealsDiscountValue, promoCode: promo_code, hasReward: Boolean(reward_promotion_id),
    })
    const flashDiscount = flash?.discount_amount ?? 0

    // Vouchers stack with meal deals, whose savings are already off the food total here, and
    // with flash deals, with each other unless a campaign
    // says otherwise, and with promo codes or rewards only when the campaign allows it.
    const phoneKey = voucherPhoneKey(customer_phone)
    const foodPence = Math.round((subtotal - dealsDiscountValue) * 100)
    const chosenVouchers = chosenVouchersOf(bodyRaw)
    const vouchers: VoucherQuote[] = []
    if (chosenVouchers.length > 0) {
      // The page already insists on one; without it the first-order check could be skipped.
      if (!phoneKey) {
        return NextResponse.json({ error: 'Please enter a valid UK phone number to use a voucher.' }, { status: 400 })
      }
      const quoted = await quoteVouchers(chosenVouchers.map((v) => v.code), {
        userId, phoneKey, headers: request.headers,
        basket: {
          subtotalPence: foodPence, deliveryFeePence: Math.round(effectiveDeliveryFee * 100),
          orderType: order_type === 'pickup' ? 'pickup' : 'delivery',
          deals: basket.voucherDeals, items: basket.voucherItems,
        },
        fulfilmentAt: scheduled_for ? new Date(scheduled_for) : new Date(),
        promoCode: promo_code, rewardId: reward_promotion_id,
        otherDiscountPence: Math.round((discountAmount + rewardDiscountValue + flashDiscount) * 100),
      })
      // All or nothing: the customer agreed to a total with every one of them in it.
      for (const result of quoted) {
        if (!result.ok) {
          const { body, init } = refusalResponse(result.refusal)
          return NextResponse.json({ ...body, voucher_code: result.code }, init)
        }
        vouchers.push(result.quote)
      }
    }
    const voucherPence = (kind: VoucherQuote['appliesTo']) =>
      vouchers.reduce((sum, v) => sum + (v.appliesTo === kind ? v.discountPence : 0), 0)
    // A delivery voucher lowers the fee itself, so receipts and refunds see what was paid.
    effectiveDeliveryFee = (Math.round(effectiveDeliveryFee * 100) - voucherPence('delivery')) / 100
    const voucherDiscount = voucherPence('food') / 100

    const totalDiscountForStripe = discountAmount + dealsDiscountValue + rewardDiscountValue + voucherDiscount + flashDiscount
    let stripeCouponId: string | undefined
    if (totalDiscountForStripe > 0) {
      const coupon = await stripe.coupons.create({
        amount_off: Math.round(totalDiscountForStripe * 100),
        currency:   'gbp',
        duration:   'once',
        name:       promo_code?.trim().toUpperCase() || vouchers.map((v) => v.title).join(' + ').slice(0, 40) || (flashDiscount > 0 ? 'Flash deal' : 'Discount'),
      })
      stripeCouponId = coupon.id
    }

    const total = Math.round(
      (subtotal - discountAmount - dealsDiscountValue - rewardDiscountValue - voucherDiscount - flashDiscount + effectiveDeliveryFee) * 100,
    ) / 100

    if (total < 0) {
      return NextResponse.json({ error: 'Discount total cannot exceed order subtotal' }, { status: 400 })
    }

    // Insert pending order
    const { data: order, error: orderError } = await supabaseAdmin
      .from('orders')
      .insert({
        status:              'pending',
        order_type:          order_type ?? 'delivery',
        total_amount:        total,
        delivery_fee:        effectiveDeliveryFee,
        user_id:             userId,
        customer_name:       customer_name       ?? null,
        customer_phone:      customer_phone      ?? null,
        delivery_address:    delivery_address    ?? null,
        delivery_postcode:   delivery_postcode   ?? postcode ?? null,
        customer_notes:      customer_notes      ?? null,
        customer_email:      customer_email      ?? authUser?.email ?? null,
        promo_code_used:     discountAmount > 0
          ? (promo_code?.trim().toUpperCase() ?? null)
          : vouchers.length > 0 ? vouchers.map((v) => formatVoucherCode(v.code)).join(', ')
          : flashDiscount > 0 ? (flash?.code || 'Flash deal') : null,
        discount_applied:    Math.round((discountAmount + voucherDiscount + flashDiscount) * 100) / 100,
        scheduled_for:       scheduled_for ?? null,
        applied_deals:       appliedDeals.length > 0 ? appliedDeals : null,
      })
      .select('id')
      .single()

    if (orderError || !order) {
      console.error('Supabase order insert error:', orderError)
      return NextResponse.json({ error: 'Failed to create order' }, { status: 500 })
    }

    // Insert order items with structured extras/removals. Deal units carry the deal they
    // were expanded from and the box they belong to, so the kitchen can show each box
    // with its own contents. The cart numbers one box per cart line; a cart that predates
    // that (or any row missing the number) is numbered here, first line met is box 1.
    //
    // Rows are compacted (one row per identical unit shape), so a multi-box line cannot
    // carry one price per box. The first row of each deal line therefore carries
    // deal_unit_price and later boxes are blank: the column means "this box sold at this
    // price", as priceBasket worked it out from the deal.
    const boxCount = new Map<string, number>()
    const boxOfLine = new Map<string, number>()
    const pricedLine = new Set<string>()
    const itemsWithBox = items.map((item) => {
      if (!item.deal_id) return { ...item, deal_instance: null as number | null, deal_unit_price: null as number | null }
      let instance = item.deal_instance
      if (!(typeof instance === 'number' && instance > 0)) {
        const lineKey = `${item.deal_id}|${item.deal_line ?? ''}`
        if (!boxOfLine.has(lineKey)) {
          const next = (boxCount.get(item.deal_id) ?? 0) + 1
          boxCount.set(item.deal_id, next)
          boxOfLine.set(lineKey, next)
        }
        instance = boxOfLine.get(lineKey)!
      }
      const lineKey = `${item.deal_id}|${item.deal_line ?? ''}`
      const unitPrice = pricedLine.has(lineKey) ? null : item.deal_price ?? null
      pricedLine.add(lineKey)
      return { ...item, deal_instance: instance, deal_unit_price: unitPrice }
    })

    const { error: itemsError } = await supabaseAdmin
      .from('order_items')
      .insert(
        itemsWithBox.map((item) => ({
          order_id:    order.id,
          item_name:   item.name,
          quantity:    item.quantity,
          unit_price:  item.price,
          extras:      item.extras      ?? [],
          removals:    item.removals    ?? [],
          spicy_level: item.spicy_level ?? null,
          additions:   item.additions   ?? [],
          notes:       item.notes       ?? null,
          deal_id:       item.deal_id       ?? null,
          deal_instance: item.deal_instance ?? null,
          deal_unit_price: item.deal_unit_price ?? null,
        })),
      )

    if (itemsError) {
      console.error('Supabase order_items insert error:', itemsError)
      return NextResponse.json({ error: 'Failed to save order items' }, { status: 500 })
    }

    // The free line goes in before redeem_reward charges for it. Deleting the
    // order is only a safe cleanup while nothing has been spent: unlocked_rewards
    // and loyalty_transactions both hold order_id ON DELETE SET NULL, so a delete
    // after the charge leaves the points gone and the reward consumed with no
    // order to show for either.
    if (rewardFreeItem) {
      const { error: freeItemError } = await supabaseAdmin.from('order_items').insert({
        order_id:     order.id,
        menu_item_id: rewardFreeItem.id,
        item_name:    rewardFreeItem.name,
        quantity:     1,
        unit_price:   0,
        notes:        FREE_ITEM_NOTE,
      })

      if (freeItemError) {
        console.error('Free reward item insert error:', freeItemError)
        await supabaseAdmin.from('orders').delete().eq('id', order.id)
        return NextResponse.json({ error: 'Failed to add the free reward item' }, { status: 500 })
      }
    }

    // Hold the vouchers once the order exists and before any points are spent. A refusal here
    // means one was taken since the quote above; nothing is spent yet, so the order can go.
    if (vouchers.length > 0) {
      const refused = await holdVouchers({
        vouchers: vouchers.map((v) => ({
          code: v.code, discountPence: v.discountPence, source: chosenVouchers.find((c) => c.code === v.code)?.source ?? 'manual',
        })),
        orderId: order.id, userId, phoneKey,
        // The household is only known for deliveries.
        addressKey: order_type === 'pickup' ? null : voucherAddressKey(delivery_address, delivery_postcode ?? postcode),
        subtotalPence: foodPence,
        expireSession: (id) => stripe.checkout.sessions.expire(id),
      })
      if (refused) {
        await supabaseAdmin.from('orders').delete().eq('id', order.id)
        const { body, init } = refusalResponse(refused.refusal)
        return NextResponse.json({ ...body, voucher_code: refused.code }, init)
      }
      heldOrderId = order.id
    }

    // Charge the reward after the order exists so one RPC transaction links the
    // point debit, the unlocked_rewards row and the order together — there is no
    // window where points are spent against an order id that never materialises.
    // A rejection here deletes the order instead (order_items cascade): an
    // abandoned order row is recoverable, silently spent points are not. Nothing
    // has been charged to the card at this point — the Stripe session is created
    // further down.
    let rewardPointsSpent = 0
    if (reward_promotion_id && userId) {
      const { data: redeemed, error: rewardError } = await supabaseAdmin
        .rpc('redeem_reward', {
          p_uid:          userId,
          p_promotion_id: reward_promotion_id,
          p_order_id:     order.id,
        })

      if (rewardError) {
        // Before the delete, which would detach the hold from its order.
        if (heldOrderId) await releaseVoucher(heldOrderId)
        heldOrderId = null
        await supabaseAdmin.from('orders').delete().eq('id', order.id)
        const message = REWARD_ERRORS[rewardError.code]
        if (!message) {
          console.error('Reward redemption error:', rewardError)
          return NextResponse.json({ error: 'Failed to redeem reward' }, { status: 500 })
        }
        return NextResponse.json({ error: message }, { status: 400 })
      }

      rewardPointsSpent = (redeemed as { points_spent: number }).points_spent
      rewardOrderId = order.id
    }

    // Loyalty: the points this order will earn, credited by awardOrderPoints once it is
    // paid for. A catalog reward's point debit and its
    // loyalty_transactions row are written inside the redeem_reward RPC above,
    // so the spend is only echoed onto the order row here for receipts.
    if (userId) {
      // The rate is the customer's tier now, so this order cannot earn itself a higher one.
      const [rates, { data: profile }] = await Promise.all([
        loadLoyaltyRates(),
        supabaseAdmin
          .from('profiles')
          .select('current_tier_id')
          .eq('id', userId)
          .maybeSingle(),
      ])

      let multiplier = 1
      if (profile?.current_tier_id) {
        const { data: tier } = await supabaseAdmin
          .from('loyalty_tiers')
          .select('multiplier')
          .eq('id', profile.current_tier_id)
          .maybeSingle()
        if (tier) multiplier = Number(tier.multiplier)
      }

      // A sale is never lost over points: unreadable rates fall back to the defaults.
      const pointsEarned = pointsEarnedFor(subtotal, rates ?? DEFAULT_LOYALTY_RATES, multiplier)
      if (pointsEarned > 0 || rewardPointsSpent > 0) {
        await supabaseAdmin.from('orders').update({
          points_earned: pointsEarned, points_redeemed: rewardPointsSpent,
        }).eq('id', order.id)
      }
    }

    // Create Stripe checkout session
    // unit_amount = (base price + extras) × 100 — `item.price` already includes extras
    const lineItems = items.map((item) => {
      const description = [
        ...(item.spicy_level ? [`Spicy: ${item.spicy_level}`] : []),
        ...item.extras.map((e) => `+ ${formatExtra(e)}`),
      ].join(', ')
      return {
        price_data: {
          currency: 'gbp',
          unit_amount: Math.round(item.price * 100),
          product_data: {
            name: item.name,
            ...(description && { description }),
          },
        },
        quantity: item.quantity,
      }
    })

    if (effectiveDeliveryFee > 0) {
      lineItems.push({
        price_data: {
          currency: 'gbp',
          unit_amount: Math.round(effectiveDeliveryFee * 100),
          product_data: { name: 'Delivery' },
        },
        quantity: 1,
      })
    }

    // Manual capture when the shop wants to vet each order: the card is
    // authorised, not charged, and the kitchen captures on Accept. `capture_method`
    // is immutable per PaymentIntent, so it must be decided here, at creation —
    // and Checkout Sessions only honour it through `payment_intent_data`.
    const manualCapture = storeSettings?.auto_accept_orders === false

    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      line_items: lineItems,
      ...(stripeCouponId && { discounts: [{ coupon: stripeCouponId }] }),
      ...(manualCapture && { payment_intent_data: { capture_method: 'manual' as const } }),
      metadata: { orderId: order.id, ...(postcode && { postcode }), ...(promo_code && { promo_code }), ...(vouchers.length > 0 && { [VOUCHER_METADATA_KEY]: vouchers.map((v) => v.code).join(',') }) },
      // Sessions last 24 hours by default. This one must close before its voucher hold does,
      // and a reward spent on an unpaid order only comes back once the page has closed.
      ...((vouchers.length > 0 || rewardOrderId) && { expires_at: Math.floor(Date.now() / 1000) + VOUCHER_SESSION_MINUTES * 60 }),
      success_url: `${origin}/track/${order.id}?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url:  `${origin}/order?canceled=true`,
    })

    // The payment page is live: from here the webhook settles the voucher and the reward.
    heldOrderId = null
    rewardOrderId = null

    // Store Stripe session ID for reconciliation. The PaymentIntent may arrive as
    // a bare id, so it is read from the session rather than assumed.
    const paymentIntentId =
      typeof session.payment_intent === 'string'
        ? session.payment_intent
        : session.payment_intent?.id ?? null

    await supabaseAdmin
      .from('orders')
      .update({
        stripe_session_id: session.id,
        ...(paymentIntentId && { stripe_payment_intent_id: paymentIntentId }),
      })
      .eq('id', order.id)

    // Save the customer's contact and address for next time. Silently skips guests, and
    // can never fail the checkout: it runs after the Stripe session already exists.
    // `saveAddress: false` is honoured; absent means save (the pre-feature behaviour).
    if (bodyRaw.saveAddress !== false) {
      await saveCheckoutAddressSafely(
        userId,
        {
          order_id:          order.id,
          order_type:        order_type ?? 'delivery',
          customer_name:     customer_name  ?? null,
          customer_phone:    customer_phone ?? null,
          delivery_address:  delivery_address ?? null,
          delivery_postcode: delivery_postcode ?? postcode ?? null,
        },
      )
    }

    // The browser keeps the id, to empty the cart if the customer pays but never comes back.
    return NextResponse.json({ url: session.url, orderId: order.id })
  } catch (err) {
    console.error('Checkout error:', err)
    if (heldOrderId) await releaseVoucher(heldOrderId)
    if (rewardOrderId) await returnReward(rewardOrderId)
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Internal server error' },
      { status: 500 },
    )
  }
}
