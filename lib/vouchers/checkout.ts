// Voucher checks and holds shared by POST /api/vouchers/validate and POST /api/checkout, so
// the preview and the charge can never disagree. Rules live in evaluate.ts; anything that
// can race is decided again by reserve_voucher under a row lock.

import { supabaseAdmin } from '@/lib/supabase-admin'
import { parseVoucherCode } from './code'
import { evaluateVoucher, remainderOf, voucherRank, type VoucherBasket, type VoucherRemainder, type VoucherRules } from './evaluate'
import { refusalForSqlState, type VoucherRefusal } from './refusals'
import { releaseVoucher } from './lifecycle'
import { MAX_VOUCHERS_PER_ORDER, type ChosenVoucher, type VoucherSource } from './session'
import { benefitLabel } from './wallet'

/** Stripe refuses under 30 minutes by its own clock, so one minute covers clock drift. */
export const VOUCHER_SESSION_MINUTES = 31
/** Outlives the Stripe session, so a code is never freed while it can still be paid for. */
export const VOUCHER_HOLD_MINUTES = 35

export const RATE_LIMITED: VoucherRefusal = { reason: 'rate_limited', retryAfterSeconds: 600 }

export const voucherSourceOf = (value: unknown): VoucherSource =>
  value === 'qr_scan' || value === 'dashboard_click' ? value : 'manual'

/**
 * The vouchers a request asks for: `vouchers: [{code, source}]`, or the single `voucher_code`
 * and `voucher_source` that pages loaded before stacking send. One more than the limit is kept,
 * so that it is refused with a reason, and the rest are dropped.
 */
export function chosenVouchersOf(body: { vouchers?: unknown; voucher_code?: unknown; voucher_source?: unknown }): ChosenVoucher[] {
  const asked = Array.isArray(body.vouchers) ? body.vouchers : [{ code: body.voucher_code, source: body.voucher_source }]
  const chosen = new Map<string, ChosenVoucher>()
  for (const v of asked) {
    if (typeof v?.code !== 'string' || !v.code.trim()) continue
    const code = parseVoucherCode(v.code) ?? v.code.trim().slice(0, 40)
    if (!chosen.has(code)) chosen.set(code, { code, source: voucherSourceOf(v.source) })
    if (chosen.size > MAX_VOUCHERS_PER_ORDER) break
  }
  return [...chosen.values()]
}

interface CampaignRow extends VoucherRules {
  customer_title: string
  customer_subtitle: string | null
  first_order_only: boolean
  /** Works alongside other vouchers. */
  stackable: boolean
  /** Works alongside a promo code or a loyalty reward. */
  combines_with_codes: boolean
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
  userId: string | null
  phoneKey: string | null
  headers: Headers
  /** deliveryFeePence is null while the delivery postcode is not known yet. */
  basket: Omit<VoucherBasket, 'deliveryFeePence'> & { deliveryFeePence: number | null }
  /** When the food is wanted: the scheduled slot, or now for an ASAP order. */
  fulfilmentAt: Date
  promoCode?: string | null
  rewardId?: string | null
  /** Flash deal, promo and reward money already off the food; the last two only when the campaign allows them. */
  otherDiscountPence?: number
}

export type VoucherQuoteResult = { ok: true; quote: VoucherQuote } | { ok: false; refusal: VoucherRefusal }
/** One per code asked about, in the same order. */
export type VoucherQuotes = ({ code: string } & VoucherQuoteResult)[]

/** Who is guessing: the network address, plus the account when signed in. */
export function voucherAttemptKeys(userId: string | null, headers: Headers): string[] {
  const ip = headers.get('x-real-ip')?.trim() || headers.get('x-forwarded-for')?.split(',')[0].trim() || 'unknown'
  return [`ip:${ip}`, ...(userId ? [`user:${userId}`] : [])]
}

const refuse = (refusal: VoucherRefusal) => ({ ok: false as const, refusal })

type Found = { ok: true; voucher: VoucherRow } | ReturnType<typeof refuse>

/** Looks a typed code up, counting wrong ones against whoever is asking. */
async function findVoucher(typed: string, input: VoucherQuoteInput): Promise<Found> {
  // The check digit catches typos without a database read, and without using up an attempt.
  const code = parseVoucherCode(typed)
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
  return { ok: true, voucher }
}

/** Looks up every code. The order can take MAX_VOUCHERS_PER_ORDER, so more are not looked up. */
export async function findVouchers(codes: string[], input: VoucherQuoteInput): Promise<({ code: string } & Found)[]> {
  const found: ({ code: string } & Found)[] = []
  // One at a time: each wrong code has to count before the next one is tried.
  for (const [i, code] of codes.entries()) {
    found.push({ code, ...(i < MAX_VOUCHERS_PER_ORDER ? await findVoucher(code, input) : refuse({ reason: 'too_many_vouchers' })) })
  }
  return found
}

/**
 * What each code is worth on this order together with the others. Throws only on a database
 * fault. Every ordinary "no" comes back as a refusal, and the rest are priced without it.
 */
export async function quoteVouchers(codes: string[], input: VoucherQuoteInput): Promise<VoucherQuotes> {
  const found = await findVouchers(codes, input)
  const priced = await priceVouchers(found.flatMap((f) => (f.ok ? [f.voucher] : [])), input)
  return found.map((f) => ({ code: f.code, ...(f.ok ? priced.get(f.voucher.code)! : f) }))
}

/**
 * Prices vouchers this customer is entitled to look at as one order, by code. The first
 * chosen wins a conflict; the money is worked out in the fixed order of `voucherRank`.
 */
export async function priceVouchers(vouchers: VoucherRow[], input: VoucherQuoteInput): Promise<Map<string, VoucherQuoteResult>> {
  const results = new Map<string, VoucherQuoteResult>()
  const accepted: VoucherRow[] = []
  // Each on its own first, so one that cannot be used at all never blocks another.
  const alone = await Promise.all(vouchers.map((v) => assessVoucher(v, input)))
  for (const [i, voucher] of vouchers.entries()) {
    const result = alone[i]
    if (!result.ok) results.set(voucher.code, result)
    else if (accepted.length >= MAX_VOUCHERS_PER_ORDER) results.set(voucher.code, refuse({ reason: 'too_many_vouchers' }))
    else if (accepted.some((a) => !(a.voucher_campaigns.stackable && voucher.voucher_campaigns.stackable))) {
      results.set(voucher.code, refuse({ reason: 'not_stackable', conflictsWith: 'voucher' }))
    } else {
      accepted.push(voucher)
      results.set(voucher.code, result)
    }
  }
  if (accepted.length < 2) return results
  const left = remainderOf(knownBasket(input), input.otherDiscountPence)
  accepted.sort((a, b) => voucherRank(a.voucher_campaigns) - voucherRank(b.voucher_campaigns) || a.code.localeCompare(b.code))
  for (const voucher of accepted) results.set(voucher.code, await evaluateRow(voucher, input, left))
  return results
}

const knownBasket = (input: VoucherQuoteInput): VoucherBasket => ({ ...input.basket, deliveryFeePence: input.basket.deliveryFeePence ?? 0 })

/** Judges one voucher as if it were the only one on the order. */
async function assessVoucher(voucher: VoucherRow, input: VoucherQuoteInput): Promise<VoucherQuoteResult> {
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

  if (!campaign.combines_with_codes) {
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
  return evaluateRow(voucher, input, remainderOf(knownBasket(input), input.otherDiscountPence))
}

/** Stacked discounts come out of `left`, so together they can never take the food below zero. */
async function evaluateRow(voucher: VoucherRow, input: VoucherQuoteInput, left: VoucherRemainder): Promise<VoucherQuoteResult> {
  const campaign = voucher.voucher_campaigns
  const result = evaluateVoucher(campaign, knownBasket(input), input.fulfilmentAt, left)
  if (!result.ok) {
    switch (result.reason) {
      case 'min_spend':
        return refuse({ reason: 'min_spend', shortfallPence: result.shortfallPence, benefit: benefitLabel(campaign) })
      case 'missing_deal':
        return refuse({ reason: 'missing_deal', deals: await namesOf('deals', result.dealIds) })
      case 'missing_choice': {
        const [deals, items] = await Promise.all([
          result.dealIds.length > 0 ? namesOf('deals', result.dealIds) : [], namesOf('menu_items', result.itemIds),
        ])
        return refuse({ reason: 'missing_choice', deals, items })
      }
      case 'missing_item': {
        const [item] = await namesOf('menu_items', [result.menuItemId])
        return refuse({ reason: 'missing_item', item: item ?? { id: result.menuItemId, name: 'the free item' } })
      }
      case 'outside_window':
        return refuse({
          reason: 'outside_window', days: campaign.valid_days_of_week,
          startTime: campaign.valid_time_start?.slice(0, 5) ?? null, endTime: campaign.valid_time_end?.slice(0, 5) ?? null,
        })
      case 'wrong_channel':
        return refuse({ reason: 'wrong_channel', requires: result.requires })
      default:
        return refuse({ reason: result.reason })
    }
  }

  return {
    ok: true,
    quote: {
      code: voucher.code, title: campaign.customer_title, subtitle: campaign.customer_subtitle,
      expiresAt: voucher.expires_at, discountPence: result.discountPence, appliesTo: result.appliesTo,
    },
  }
}

async function namesOf(table: 'deals' | 'menu_items', ids: string[]): Promise<{ id: string; name: string }[]> {
  // Enough to say what to add; an offer can cover the whole menu.
  const { data } = await supabaseAdmin.from(table).select('id, name').in('id', ids.slice(0, 20))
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
  vouchers: { code: string; discountPence: number; source: VoucherSource }[]
  orderId: string
  subtotalPence: number
  addressKey: string | null
  /** Closes a Stripe Checkout Session. Must reject if that session can no longer be closed. */
  expireSession: (sessionId: string) => Promise<unknown>
}

/** Holds one use of every voucher, or none. Null means held; otherwise which one and why. Throws on a fault. */
export async function holdVouchers(input: VoucherHoldInput): Promise<{ code: string; refusal: VoucherRefusal } | null> {
  const reserve = () => supabaseAdmin.rpc('reserve_vouchers', {
    p_order_id: input.orderId, p_user_id: input.userId, p_subtotal_pence: input.subtotalPence,
    p_vouchers: input.vouchers.map((v) => ({ code: v.code, discount_pence: v.discountPence, source: v.source })),
    p_hold_until: new Date(Date.now() + VOUCHER_HOLD_MINUTES * 60_000).toISOString(),
    p_phone_key: input.phoneKey, p_address_key: input.addressKey,
  })
  // The database names the refused code in the error's detail.
  const refused = (details: string | null | undefined) => (input.vouchers.find((v) => v.code === details) ?? input.vouchers[0]).code
  let { error } = await reserve()
  // Someone who went back from the payment page and tried again is blocked by themselves,
  // possibly on a different old checkout for each voucher.
  for (let tries = 0; tries < input.vouchers.length; tries++) {
    if (error?.code !== 'VC006' && error?.code !== 'VC007') break
    if (!await closeOwnCheckouts(refused(error.details), input)) break
    ;({ error } = await reserve())
  }
  if (!error) return null
  const refusal = refusalForSqlState(error.code)
  if (!refusal) throw error
  return { code: refused(error.details), refusal }
}

/**
 * Closes this customer's earlier unpaid checkouts for the same code and frees their holds.
 * Stripe has to confirm each session is closed first: one that was paid, or cannot be
 * closed, keeps its hold, so a voucher is never freed while it can still be paid for.
 */
async function closeOwnCheckouts(code: string, input: VoucherHoldInput): Promise<boolean> {
  const { data: voucher } = await supabaseAdmin.from('vouchers').select('id').eq('code', code).maybeSingle()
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
