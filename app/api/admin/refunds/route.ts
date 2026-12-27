import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { getUserPermissions, hasPermission } from '@/lib/get-user-permissions'
import { createStripeRefund, retrieveCheckoutSession, retrieveRefundablePayment } from '@/lib/kitchen/stripe-adapter'
import { takeBackPoints } from '@/lib/loyalty/award'
import { reinstateVoucherOnFullRefund } from '@/lib/vouchers/lifecycle'
import { failedRefunds } from '@/lib/refunds/failed'
import { isUuid } from '@/lib/vouchers/campaign'
import { londonMidnight } from '@/lib/refunds/london-day'
import { NOTE_MAX, REFUND_REASONS, REFUND_TYPES, UNPAID_STATUSES, quoteRefund, type PastRefund, type RefundOrder, type RefundType } from '@/lib/refunds/refund-math'

export const dynamic = 'force-dynamic'

export const PAGE_SIZE = 50
const ORDER_FIELDS = `
  id, short_ref, created_at, status, order_type, customer_name, customer_email, customer_phone,
  delivery_address, delivery_postcode, total_amount, delivery_fee, discount_applied, refunded_amount, refund_status,
  stripe_payment_intent_id, stripe_session_id,
  order_items ( id, item_name, quantity, unit_price, extras, deal_id ),
  refunds ( id, amount_pence, refund_type, status, refunded_items_json, reason, note, issued_by_email, stripe_refund_id, created_at )
`

async function authorise() {
  const perms = await getUserPermissions()
  return perms && hasPermission(perms, 'Refunds') ? perms : null
}

type OrderRow = RefundOrder & { stripe_payment_intent_id: string | null; stripe_session_id: string | null; refunds: (PastRefund & { id: string })[] }

/** The payment to refund: stored at checkout, or recovered (and saved) from the Checkout Session. */
async function paymentIntentOf(order: OrderRow): Promise<string | null> {
  if (order.stripe_payment_intent_id) return order.stripe_payment_intent_id
  if (!order.stripe_session_id) return null
  const found = await retrieveCheckoutSession(order.stripe_session_id).catch(() => null)
  const raw = found?.status === 'ok' ? found.session.payment_intent : null
  const id = typeof raw === 'string' ? raw : raw?.id ?? null
  if (id) await supabaseAdmin.from('orders').update({ stripe_payment_intent_id: id }).eq('id', order.id)
  return id
}

/**
 *   GET ?id=…                                          one order + what Stripe says is refundable
 *   GET ?q=…&filter=today|week|partial|all&offset=N   paid orders, PAGE_SIZE at a time
 *   GET ?view=history                                  every refund, newest first
 *   GET ?view=failed                                   failed refunds the customer is still owed
 */
export async function GET(request: NextRequest) {
  if (!(await authorise())) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const sp = request.nextUrl.searchParams

  if (sp.get('view') === 'history') {
    const { data, error } = await supabaseAdmin
      .from('refunds')
      .select('id, order_id, amount_pence, refund_type, status, reason, note, issued_by_email, stripe_refund_id, error, created_at, orders ( short_ref, customer_name, customer_email )')
      .order('created_at', { ascending: false })
      .limit(200)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ refunds: data ?? [] })
  }

  if (sp.get('view') === 'failed') {
    try {
      return NextResponse.json({ refunds: await failedRefunds() })
    } catch (err) {
      return NextResponse.json({ error: (err as Error).message }, { status: 500 })
    }
  }

  const id = sp.get('id')
  if (id) {
    const { data: order, error } = await supabaseAdmin.from('orders').select(ORDER_FIELDS).eq('id', id).maybeSingle<OrderRow>()
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    if (!order) return NextResponse.json({ error: 'Order not found.' }, { status: 404 })
    // Best effort: the panel still opens when Stripe is unreachable; POST checks again.
    let stripe = null
    try {
      const pi = await paymentIntentOf(order)
      if (pi) stripe = await retrieveRefundablePayment(pi)
    } catch { /* shown as "Stripe status unknown" */ }
    return NextResponse.json({ order, stripe })
  }

  const q = (sp.get('q') ?? '').trim().replace(/^#/, '').replace(/[%_(),*\\]/g, '').slice(0, 80)
  const filter = sp.get('filter') ?? ''
  const offset = Math.max(0, Number.parseInt(sp.get('offset') ?? '0', 10) || 0)

  // Every order that reached Stripe and is not an abandoned checkout or a held card:
  // cancelled orders included, since an order can be cancelled after it was charged.
  let query = supabaseAdmin.from('orders').select(ORDER_FIELDS)
    .not('status', 'in', `(${UNPAID_STATUSES.join(',')})`)
    .not('stripe_session_id', 'is', null)
  if (q) {
    query = query.or(`short_ref.ilike.%${q.toUpperCase()}%,customer_name.ilike.%${q}%,customer_email.ilike.%${q}%,customer_phone.ilike.%${q}%`)
  }
  const midnight = londonMidnight(new Date())
  if (filter === 'today') query = query.gte('created_at', midnight.toISOString())
  else if (filter === 'partial') query = query.eq('refund_status', 'partial')
  else if (filter === 'week') query = query.gte('created_at', new Date(midnight.getTime() - 6 * 86_400_000).toISOString())

  // One extra row says whether there is another page.
  const { data, error } = await query.order('created_at', { ascending: false }).range(offset, offset + PAGE_SIZE)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  const rows = data ?? []
  return NextResponse.json({ orders: rows.slice(0, PAGE_SIZE), hasMore: rows.length > PAGE_SIZE })
}

type Body = {
  order_id?: unknown; type?: unknown; amount_pence?: unknown; items?: unknown
  reason?: unknown; note?: unknown; idempotency_key?: unknown
}
type ClaimedRefund = { id: string; order_id: string; amount_pence: number; status: string; stripe_refund_id: string | null; error: string | null }

/** Marks the customer of a failed refund as repaid: { id }. Moves no money. */
export async function PATCH(request: NextRequest) {
  const perms = await authorise()
  if (!perms) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const body = await request.json().catch(() => null)
  if (!isUuid(body?.id)) return NextResponse.json({ error: 'Choose a refund.' }, { status: 400 })

  const { data, error } = await supabaseAdmin.from('refunds')
    .update({ settled_at: new Date().toISOString(), settled_by: perms.email })
    .eq('id', body.id).eq('status', 'failed').is('settled_at', null).not('stripe_refund_id', 'is', null)
    .select('id').maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!data) return NextResponse.json({ error: 'This refund has already been dealt with. Refresh the page.' }, { status: 409 })
  return NextResponse.json({ ok: true })
}

/** Issues one refund. The request's idempotency key makes any retry return the first result. */
export async function POST(request: NextRequest) {
  const perms = await authorise()
  if (!perms) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const body = (await request.json().catch(() => null)) as Body | null
  if (!body || typeof body.order_id !== 'string') return NextResponse.json({ error: 'Choose an order to refund.' }, { status: 400 })
  if (!REFUND_TYPES.includes(body.type as RefundType)) return NextResponse.json({ error: 'Unknown refund type.' }, { status: 400 })
  if (!REFUND_REASONS.includes(body.reason as (typeof REFUND_REASONS)[number])) return NextResponse.json({ error: 'Choose a refund reason.' }, { status: 400 })
  const key = body.idempotency_key
  if (typeof key !== 'string' || key.length < 8 || key.length > 100) return NextResponse.json({ error: 'Missing idempotency key.' }, { status: 400 })
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, NOTE_MAX) : ''

  // A key already used: replay its outcome rather than quoting again (a quote after a
  // successful full refund would only say "nothing left").
  const { data: existing } = await supabaseAdmin.from('refunds').select('*').eq('idempotency_key', key).maybeSingle()
  if (existing && existing.order_id !== body.order_id) return NextResponse.json({ error: 'Idempotency key reused for another order.' }, { status: 409 })
  if (existing?.status === 'succeeded') {
    await takeBackPoints(existing.order_id, existing.id)
    await reinstateVoucherOnFullRefund(existing.order_id)
    return NextResponse.json({ refund: existing, replayed: true })
  }
  if (existing?.status === 'failed') return NextResponse.json({ error: existing.error ?? 'Stripe declined this refund.' }, { status: 502 })

  const { data: order, error: orderError } = await supabaseAdmin
    .from('orders').select(ORDER_FIELDS).eq('id', body.order_id).maybeSingle<OrderRow>()
  if (orderError) return NextResponse.json({ error: orderError.message }, { status: 500 })
  if (!order) return NextResponse.json({ error: 'Order not found.' }, { status: 404 })

  const paymentIntentId = await paymentIntentOf(order)

  let claimed: ClaimedRefund
  if (existing) {
    claimed = existing as ClaimedRefund // pending: a retry resumes the same Stripe request
  } else {
    if (!paymentIntentId) return NextResponse.json({ error: 'No Stripe payment is linked to this order.' }, { status: 409 })

    // Stripe is the authority on what was captured and what is still refundable, so a
    // voided hold or money refunded outside this panel can never be refunded again.
    let payment: Awaited<ReturnType<typeof retrieveRefundablePayment>>
    try {
      payment = await retrieveRefundablePayment(paymentIntentId)
    } catch {
      return NextResponse.json({ error: 'Could not reach Stripe to check this payment. Try again.' }, { status: 503 })
    }
    if (payment.status !== 'succeeded') {
      return NextResponse.json({ error: `Stripe has no captured payment for this order (status: ${payment.status}).` }, { status: 409 })
    }

    const quote = quoteRefund(order, order.refunds ?? [], {
      type: body.type as RefundType,
      amount_pence: body.amount_pence as number,
      items: Array.isArray(body.items) ? body.items : [],
    }, payment.refundablePence)
    if (!quote.ok) return NextResponse.json({ error: quote.error }, { status: 400 })

    const { data, error } = await supabaseAdmin.rpc('claim_refund', {
      p_order_id: order.id, p_key: key, p_amount_pence: quote.amountPence, p_type: body.type,
      p_items: quote.items, p_reason: body.reason, p_note: note || null,
      p_staff_id: perms.userId ?? null, p_staff_email: perms.email,
    })
    if (error) {
      const over = error.message?.includes('RF409')
      return NextResponse.json({ error: over ? 'That is more than is left to refund. Refresh and try again.' : error.message }, { status: over ? 409 : 500 })
    }
    claimed = data as ClaimedRefund
  }

  if (!paymentIntentId) {
    await supabaseAdmin.rpc('finalize_refund', { p_refund_id: claimed.id, p_status: 'failed', p_stripe_refund_id: null, p_error: 'No Stripe payment found' })
    return NextResponse.json({ error: 'No Stripe payment is linked to this order.' }, { status: 409 })
  }

  try {
    const refund = await createStripeRefund(paymentIntentId, claimed.amount_pence, key)
    const failed = refund.status === 'failed' || refund.status === 'canceled'
    const { data: final } = await supabaseAdmin.rpc('finalize_refund', {
      p_refund_id: claimed.id, p_status: failed ? 'failed' : 'succeeded', p_stripe_refund_id: refund.id,
      p_error: failed ? `Stripe refund ${refund.status}` : null,
    })
    if (failed) return NextResponse.json({ error: `Stripe reported the refund as ${refund.status}.` }, { status: 502 })
    // The webhook may already have recorded a failure newer than the answer above.
    if (final?.status === 'failed') return NextResponse.json({ error: final.error ?? 'Stripe declined this refund.' }, { status: 502 })
    await takeBackPoints(claimed.order_id, claimed.id)
    await reinstateVoucherOnFullRefund(claimed.order_id)
    return NextResponse.json({ refund: final ?? { ...claimed, status: 'succeeded', stripe_refund_id: refund.id } })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Stripe refund failed'
    // Only a definite "no" from Stripe frees the money. A timeout or outage may have
    // refunded anyway, so the claim stays pending and a retry with the same key asks
    // Stripe again, which returns the first refund rather than making a second.
    const type = (err as { type?: string } | null)?.type
    if (type === 'StripeInvalidRequestError' || type === 'StripeCardError') {
      await supabaseAdmin.rpc('finalize_refund', { p_refund_id: claimed.id, p_status: 'failed', p_stripe_refund_id: null, p_error: message })
      return NextResponse.json({ error: `Stripe refused the refund: ${message}` }, { status: 502 })
    }
    return NextResponse.json({ error: 'Stripe did not confirm the refund. Press retry: it will not refund twice.', retry: true }, { status: 503 })
  }
}
