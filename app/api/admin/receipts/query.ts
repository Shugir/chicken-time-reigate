// The order search shared by Receipts and Order Management > Orders.
import { supabaseAdmin } from '@/lib/supabase-admin'
import type { AdminReceiptOrder } from '@/components/admin/receipts/types'
import { isYmd, londonDayStartIso, nextYmd } from '@/lib/reports/periods'

/** Whole London days, like Reports. */
export function dayBounds(sp: URLSearchParams): { start: string | null; end: string | null } {
  const from = sp.get('date_from')?.trim()
  const to = sp.get('date_to')?.trim()
  return { start: isYmd(from) ? londonDayStartIso(from) : null, end: isYmd(to) ? londonDayStartIso(nextYmd(to)) : null }
}

/** The search text, without a leading # or the characters that mean something in a filter. */
export const searchText = (sp: URLSearchParams) =>
  (sp.get('q')?.trim() ?? '').replace(/^#/, '').replace(/[%_(),*\\]/g, '')
const FULL_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

export function buildQuery(sp: URLSearchParams, count?: 'exact') {
  const safeQ      = searchText(sp)
  const driverId   = sp.get('driver_id')?.trim() ?? ''
  const statuses   = sp.get('status')?.trim() ?? ''
  const { start, end } = dayBounds(sp)
  const amountMin  = sp.get('amount_min')?.trim() ?? ''
  const amountMax  = sp.get('amount_max')?.trim() ?? ''

  let query = supabaseAdmin
    .from('orders')
    .select(`
      id, created_at, order_type, customer_name, customer_email, customer_phone, customer_notes,
      delivery_address, delivery_postcode, total_amount, status, delivery_status,
      promo_code_used, discount_applied, applied_deals, driver_id, stripe_session_id, refunded_amount, refund_status,
      delivery_fee, stripe_payment_intent_id, accepted_at,
      drivers!orders_driver_id_fkey ( name ),
      order_items ( id, item_name, quantity, unit_price, extras, removals, spicy_level, additions, notes, deal_id, deal_instance, deal_unit_price )
    `, { count })
    .order('created_at', { ascending: false })
    .order('id')

  if (safeQ) {
    query = query.or(
      `customer_name.ilike.%${safeQ}%,customer_phone.ilike.%${safeQ}%,` +
      `customer_email.ilike.%${safeQ}%,delivery_postcode.ilike.%${safeQ}%,` +
      `short_ref.ilike.%${safeQ}%` + (FULL_ID.test(safeQ) ? `,id.eq.${safeQ}` : '')
    )
  }
  if (driverId) query = query.eq('driver_id', driverId)
  // An unpaid checkout is not an order: listed only when asked for.
  query = statuses ? query.in('status', statuses.split(',')) : query.neq('status', 'pending')
  if (start) query = query.gte('created_at', start)
  if (end)   query = query.lt('created_at', end)
  const minVal = Number(amountMin)
  const maxVal = Number(amountMax)
  if (amountMin && !isNaN(minVal)) query = query.gte('total_amount', minVal)
  if (amountMax && !isNaN(maxVal)) query = query.lte('total_amount', maxVal)

  return query
}

export function normalise(raw: Record<string, unknown>[]): AdminReceiptOrder[] {
  return raw.map((o) => ({
    id:                o.id as string,
    created_at:        o.created_at as string,
    order_type:        (o.order_type as string | null) ?? 'delivery',
    customer_name:     (o.customer_name as string | null) ?? null,
    customer_email:    (o.customer_email as string | null) ?? null,
    customer_phone:    (o.customer_phone as string | null) ?? null,
    customer_notes:    (o.customer_notes as string | null) ?? null,
    delivery_address:  (o.delivery_address as string | null) ?? null,
    delivery_postcode: (o.delivery_postcode as string | null) ?? null,
    total_amount:      Number(o.total_amount),
    delivery_fee:      o.delivery_fee == null ? null : Number(o.delivery_fee),
    status:            o.status as string,
    delivery_status:   (o.delivery_status as string | null) ?? null,
    promo_code_used:   (o.promo_code_used as string | null) ?? null,
    discount_applied:  Number(o.discount_applied ?? 0),
    applied_deals:     ((o.applied_deals as { deal_id: string; name: string; type: string; savings: number }[] | null) ?? null),
    driver_id:         (o.driver_id as string | null) ?? null,
    driver_name:       (o.drivers as { name: string } | null)?.name ?? null,
    stripe_session_id: (o.stripe_session_id as string | null) ?? null,
    refunded_amount:   Number(o.refunded_amount ?? 0),
    refund_status:     (o.refund_status as string | null) ?? null,
    order_items:       ((o.order_items as unknown[]) ?? []) as AdminReceiptOrder['order_items'],
  }))
}
