// Voucher checks and holds shared by POST /api/vouchers/validate and POST /api/checkout, so
// the preview and the charge can never disagree. Rules live in evaluate.ts; anything that
// can race is decided again by reserve_voucher under a row lock.

import { supabaseAdmin } from '@/lib/supabase-admin'
import { parseVoucherCode } from './code'
import { evaluateVoucher, type VoucherBasket, type VoucherRules } from './evaluate'
import { refusalForSqlState, type VoucherRefusal } from './refusals'
import { releaseVoucher } from './lifecycle'
import type { VoucherSource } from './session'
import { benefitLabel } from './wallet'

/** Stripe refuses under 30 minutes by its own clock, so one minute covers clock drift. */
export const VOUCHER_SESSION_MINUTES = 31
/** Outlives the Stripe session, so a code is never freed while it can still be paid for. */
export const VOUCHER_HOLD_MINUTES = 35

export const RATE_LIMITED: VoucherRefusal = { reason: 'rate_limited', retryAfterSeconds: 600 }

export const voucherSourceOf = (value: unknown): VoucherSource =>
  value === 'qr_scan' || value === 'dashboard_click' ? value : 'manual'

interface CampaignRow extends VoucherRules {
  customer_title: string
  customer_subtitle: string | null
  first_order_only: boolean
  stackable: boolean
}

export interface VoucherRow {
  id: string
  code: string
  status: 'active' | 'paused' | 'revoked'
  valid_from: string
  expires_at: string
  max_uses: number
  uses_count: number
  reserved_count: number
  assigned_user_id: string | null
  skip_first_order_check: boolean
  voucher_campaigns: CampaignRow
}

export const VOUCHER_COLUMNS =
  'id, code, status, valid_from, expires_at, max_uses, uses_count, reserved_count, assigned_user_id, skip_first_order_check, voucher_campaigns(*)'

export interface VoucherQuote {
  code: string
  title: string
  subtitle: string | null
  expiresAt: string
  discountPence: number
  appliesTo: 'food' | 'delivery'
}

export interface VoucherQuoteInput {
  code: string | null | undefined
  userId: string | null
  phoneKey: string | null
  headers: Headers
  /** deliveryFeePence is null while the delivery postcode is not known yet. */
  basket: Omit<VoucherBasket, 'deliveryFeePence'> & { deliveryFeePence: number | null }
  /** When the food is wanted: the scheduled slot, or now for an ASAP order. */
  fulfilmentAt: Date
  promoCode?: string | null
  rewardId?: string | null
  /** Flash deal, promo and reward money already off the food; the last two only when stackable. */
  otherDiscountPence?: number
}

export type VoucherQuoteResult = { ok: true; quote: VoucherQuote } | { ok: false; refusal: VoucherRefusal }

/** Who is guessing: the network address, plus the account when signed in. */
export function voucherAttemptKeys(userId: string | null, headers: Headers): string[] {
  const ip = headers.get('x-real-ip')?.trim() || headers.get('x-forwarded-for')?.split(',')[0].trim() || 'unknown'
  return [`ip:${ip}`, ...(userId ? [`user:${userId}`] : [])]
}

const refuse = (refusal: VoucherRefusal): VoucherQuoteResult => ({ ok: false, refusal })

/** Throws only on a database fault. Every ordinary "no" comes back as a refusal. */
export async function quoteVoucher(input: VoucherQuoteInput): Promise<VoucherQuoteResult> {
  // The check digit catches typos without a database read, and without using up an attempt.
  const code = parseVoucherCode(input.code)
  if (!code) return refuse({ reason: 'invalid_code' })

  const attempt = await supabaseAdmin.rpc('begin_voucher_attempt', { p_keys: voucherAttemptKeys(input.userId, input.headers) })
  if (attempt.error) throw attempt.error
  if (!attempt.data) return refuse(RATE_LIMITED)

  const { data, error } = await supabaseAdmin
    .from('vouchers')
    .select(VOUCHER_COLUMNS)
    .eq('code', code)
    .maybeSingle()
  if (error) throw error
  const voucher = data as unknown as VoucherRow | null
  // These two are what a guesser sees, so the attempt stays counted.
  if (!voucher) return refuse({ reason: 'not_found' })
  if (voucher.assigned_user_id && voucher.assigned_user_id !== input.userId) {
    return refuse({ reason: input.userId ? 'wrong_account' : 'sign_in_required' })
  }
  await supabaseAdmin.rpc('clear_voucher_attempt', { p_attempt_id: attempt.data })
  return assessVoucher(voucher, input)
}

/** Judges a voucher this customer is entitled to look at. Throws only on a database fault. */
export async function assessVoucher(voucher: VoucherRow, input: VoucherQuoteInput): Promise<VoucherQuoteResult> {
  const campaign = voucher.voucher_campaigns
  const now = Date.now()
  if (voucher.status !== 'active') return refuse({ reason: 'inactive' })
  if (Date.parse(voucher.valid_from) > now) return refuse({ reason: 'not_started', validFrom: voucher.valid_from })
  if (Date.parse(voucher.expires_at) <= now) return refuse({ reason: 'expired' })
  if (voucher.uses_count >= voucher.max_uses) return refuse({ reason: 'used_up' })
  if (voucher.uses_count + voucher.reserved_count >= voucher.max_uses
    && voucher.uses_count + await holdsByOthers(voucher.id, input) >= voucher.max_uses) {
    return refuse({ reason: 'in_use' })
  }

  if (!campaign.stackable) {
    if (input.rewardId) return refuse({ reason: 'not_stackable', conflictsWith: 'reward' })
    if (input.promoCode?.trim()) return refuse({ reason: 'not_stackable', conflictsWith: 'promo_code' })
  }

  // Phone and household are checked by reserve_voucher; this catches the usual case early.
  if (campaign.first_order_only && !voucher.skip_first_order_check && input.userId) {
    const { count, error: countError } = await supabaseAdmin
      .from('orders')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', input.userId)
      .not('status', 'in', '(pending,cancelled,failed)')
    if (countError) throw countError
    if ((count ?? 0) > 0) return refuse({ reason: 'first_order_only' })
  }

  const feeUnknown = input.basket.deliveryFeePence === null
  if (feeUnknown && campaign.offer_type === 'free_delivery' && input.basket.orderType === 'delivery') {
    return refuse({ reason: 'needs_postcode' })
  }
  const result = evaluateVoucher(
    campaign, { ...input.basket, deliveryFeePence: input.basket.deliveryFeePence ?? 0 }, input.fulfilmentAt,
  )
  if (!result.ok) {
    switch (result.reason) {
      case 'min_spend':
        return refuse({ reason: 'min_spend', shortfallPence: result.shortfallPence, benefit: benefitLabel(campaign) })
      case 'missing_deal':
        return refuse({ reason: 'missing_deal', deals: await namesOf('deals', result.dealIds) })
      case 'missing_item': {
        const [item] = await namesOf('menu_items', [result.menuItemId])
        return refuse({ reason: 'missing_item', item: item ?? { id: result.menuItemId, name: 'the free item' } })
      }
      case 'outside_window':
        return refuse({
          reason: 'outside_window', days: campaign.valid_days_of_week,
          startTime: campaign.valid_time_start?.slice(0, 5) ?? null, endTime: campaign.valid_time_end?.slice(0, 5) ?? null,
        })
      default:
        return refuse(result)
    }
  }

  // Stacked discounts share the food total and can never take it below zero.
  const discountPence = result.appliesTo === 'food'
    ? Math.min(result.discountPence, input.basket.subtotalPence - (input.otherDiscountPence ?? 0))
    : result.discountPence
  if (discountPence <= 0) return refuse({ reason: 'no_benefit' })

  return {
    ok: true,
    quote: {
      code: voucher.code, title: campaign.customer_title, subtitle: campaign.customer_subtitle,
      expiresAt: voucher.expires_at, discountPence, appliesTo: result.appliesTo,
    },
  }
}

async function namesOf(table: 'deals' | 'menu_items', ids: string[]): Promise<{ id: string; name: string }[]> {
  const { data } = await supabaseAdmin.from(table).select('id, name').in('id', ids)
  return (data ?? []) as { id: string; name: string }[]
}

type Customer = Pick<VoucherQuoteInput, 'userId' | 'phoneKey'>
const isOwnHold = (hold: { user_id: string | null; phone_key: string | null }, who: Customer) =>
  who.userId ? hold.user_id === who.userId : Boolean(who.phoneKey) && hold.phone_key === who.phoneKey

async function liveHolds(voucherId: string) {
  const { data, error } = await supabaseAdmin
    .from('voucher_redemptions')
    .select('order_id, user_id, phone_key, orders(status, stripe_session_id)')
    .eq('voucher_id', voucherId)
    .eq('state', 'reserved')
    .gte('reserved_until', new Date().toISOString())
  if (error) throw error
  return (data ?? []) as unknown as {
    order_id: string | null; user_id: string | null; phone_key: string | null
    orders: { status: string; stripe_session_id: string | null } | null
  }[]
}

const holdsByOthers = async (voucherId: string, who: Customer) =>
  (await liveHolds(voucherId)).filter((hold) => !isOwnHold(hold, who)).length

export interface VoucherHoldInput extends Customer {
  code: string
  orderId: string
  discountPence: number
  subtotalPence: number
  addressKey: string | null
  source: VoucherSource
  /** Closes a Stripe Checkout Session. Must reject if that session can no longer be closed. */
  expireSession: (sessionId: string) => Promise<unknown>
}

/** Holds one use for the order. Null means held; otherwise why not. Throws on a fault. */
export async function holdVoucher(input: VoucherHoldInput): Promise<VoucherRefusal | null> {
  const reserve = () => supabaseAdmin.rpc('reserve_voucher', {
    p_code: input.code, p_order_id: input.orderId, p_user_id: input.userId,
    p_discount_pence: input.discountPence, p_subtotal_pence: input.subtotalPence,
    p_hold_until: new Date(Date.now() + VOUCHER_HOLD_MINUTES * 60_000).toISOString(),
    p_phone_key: input.phoneKey, p_address_key: input.addressKey, p_source: input.source,
  })
  let { error } = await reserve()
  // Someone who went back from the payment page and tried again is blocked by themselves.
  if (error && (error.code === 'VC006' || error.code === 'VC007') && await closeOwnCheckouts(input)) {
    ({ error } = await reserve())
  }
  if (!error) return null
  const refusal = refusalForSqlState(error.code)
  if (!refusal) throw error
  return refusal
}

/**
 * Closes this customer's earlier unpaid checkouts for the same code and frees their holds.
 * Stripe has to confirm each session is closed first: one that was paid, or cannot be
 * closed, keeps its hold, so a voucher is never freed while it can still be paid for.
 */
async function closeOwnCheckouts(input: VoucherHoldInput): Promise<boolean> {
  const { data: voucher } = await supabaseAdmin.from('vouchers').select('id').eq('code', input.code).maybeSingle()
  if (!voucher) return false
  let freed = false
  for (const hold of await liveHolds(voucher.id)) {
    const sessionId = hold.orders?.stripe_session_id
    if (!isOwnHold(hold, input) || !hold.order_id || hold.orders?.status !== 'pending' || !sessionId) continue
    try {
      await input.expireSession(sessionId)
    } catch {
      continue
    }
    if (await releaseVoucher(hold.order_id)) freed = true
  }
  return freed
}
