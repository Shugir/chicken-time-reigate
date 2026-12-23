// Offer rules as staff edit them: checking a submitted campaign, and the ticket preview.
// Pure and shared by the admin form and its API, so both give the same answer.

import type { VoucherOfferType, VoucherRules } from './evaluate'
import { benefitLabel, targetLabel, type WalletVoucher } from './wallet'

export const OFFER_TYPES: { id: VoucherOfferType; label: string }[] = [
  { id: 'fixed_cart', label: '£ off the order' },
  { id: 'percent_cart', label: '% off the order' },
  { id: 'deal_fixed', label: '£ off a deal' },
  { id: 'deal_percent', label: '% off a deal' },
  { id: 'free_item', label: 'Free item' },
  { id: 'free_delivery', label: 'Free delivery' },
]
export const offerUses = (type: VoucherOfferType) => ({
  pounds: type === 'fixed_cart' || type === 'deal_fixed',
  percent: type === 'percent_cart' || type === 'deal_percent',
  /** Taken off one box or item, so it has to say which ones count. */
  one: type === 'deal_fixed' || type === 'deal_percent',
  item: type === 'free_item',
  // A fixed amount is its own cap.
  cap: type !== 'fixed_cart' && type !== 'deal_fixed',
})

/** The columns staff can set. The signup flag has its own endpoint, because only one can be live. */
export interface CampaignInput extends VoucherRules {
  name: string
  customer_title: string
  customer_subtitle: string | null
  first_order_only: boolean
  /** Works alongside other vouchers. */
  stackable: boolean
  /** Works alongside promo codes and loyalty rewards. */
  combines_with_codes: boolean
  default_max_uses: number
}

export interface Campaign extends CampaignInput {
  id: string
  is_active: boolean
  is_signup_offer: boolean
  created_at: string
  /** Codes already issued. They follow any later change to the rules. */
  issued: number
}

export type CampaignField = keyof CampaignInput
export type CampaignCheck = { ok: true; value: CampaignInput } | { ok: false; field: CampaignField; error: string }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v)

const MAX_PENCE = 100_000
const isPence = (v: unknown): v is number => Number.isInteger(v) && (v as number) > 0 && (v as number) <= MAX_PENCE
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '')

const MAX_TARGETS = 2000
/** The distinct ids in a list, or null when it holds anything else. */
function idList(value: unknown): string[] | null {
  const ids = Array.isArray(value) ? [...new Set(value)] : []
  return ids.length <= MAX_TARGETS && ids.every(isUuid) ? ids : null
}

export function checkCampaign(body: Record<string, unknown>): CampaignCheck {
  const no = (field: CampaignField, error: string): CampaignCheck => ({ ok: false, field, error })

  const name = text(body.name)
  if (!name || name.length > 80) return no('name', 'Give the campaign a name of up to 80 characters.')
  const title = text(body.customer_title)
  if (!title || title.length > 60) return no('customer_title', 'Give the ticket a title of up to 60 characters.')
  const subtitle = text(body.customer_subtitle)
  if (subtitle.length > 120) return no('customer_subtitle', 'Keep the ticket subtitle to 120 characters.')

  const type = OFFER_TYPES.find((t) => t.id === body.offer_type)?.id
  if (!type) return no('offer_type', 'Choose what the voucher gives.')
  const uses = offerUses(type)

  if (uses.pounds && !isPence(body.discount_pence)) return no('discount_pence', 'Enter an amount off between £0.01 and £1,000.')
  const percent = Number(body.discount_percent)
  if (uses.percent && !(percent > 0 && percent <= 100)) return no('discount_percent', 'Enter a percentage above 0, up to 100.')
  const dealIds = idList(body.applicable_deal_ids)
  if (!dealIds) return no('applicable_deal_ids', 'Choose the deals again.')
  // A form opened before there could be several free items sends the one.
  const itemIds = idList(uses.item && !Array.isArray(body.applicable_item_ids) ? [body.free_item_id] : body.applicable_item_ids)
  if (uses.item && !itemIds?.length) return no('free_item_id', 'Choose at least one free item.')
  if (!itemIds) return no('applicable_item_ids', 'Choose the items again.')
  if (uses.one && dealIds.length + itemIds.length === 0) return no('applicable_deal_ids', 'Choose at least one deal or item.')
  const cap = body.max_discount_pence ?? null
  if (uses.cap && cap !== null && !isPence(cap)) return no('max_discount_pence', 'Enter a cap between £0.01 and £1,000, or leave it empty.')
  const minimum = body.min_order_pence ?? 0
  if (minimum !== 0 && !isPence(minimum)) return no('min_order_pence', 'Enter a minimum spend between £0 and £1,000.')

  const channel = body.order_channel
  if (channel !== 'all' && channel !== 'delivery' && channel !== 'pickup') return no('order_channel', 'Choose which orders it works on.')
  if (type === 'free_delivery' && channel === 'pickup') return no('order_channel', 'Free delivery cannot be for collection only.')

  const days = Array.isArray(body.valid_days_of_week) ? [...new Set(body.valid_days_of_week)].sort() : []
  if (days.length === 0 || !days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6)) return no('valid_days_of_week', 'Choose at least one day.')
  const start = text(body.valid_time_start).slice(0, 5) || null
  const end = text(body.valid_time_end).slice(0, 5) || null
  if ([start, end].some((t) => t && !/^([01]\d|2[0-3]):[0-5]\d$/.test(t))) return no('valid_time_start', 'Enter times as HH:MM.')
  if (!start !== !end) return no('valid_time_start', 'Enter both a start and an end time, or neither.')
  if (start && start === end) return no('valid_time_start', 'The start and end times must differ.')

  const maxUses = body.default_max_uses
  if (!Number.isInteger(maxUses) || (maxUses as number) < 1 || (maxUses as number) > 1000) return no('default_max_uses', 'Enter between 1 and 1,000 uses per code.')

  return {
    ok: true,
    value: {
      name, customer_title: title, customer_subtitle: subtitle || null, offer_type: type,
      // Anything the chosen offer does not use is cleared, so no stale rule is left behind.
      discount_pence: uses.pounds ? (body.discount_pence as number) : null,
      discount_percent: uses.percent ? Math.round(percent * 100) / 100 : null,
      max_discount_pence: uses.cap ? (cap as number | null) : null,
      min_order_pence: minimum as number,
      applicable_deal_ids: dealIds, applicable_item_ids: itemIds,
      free_item_id: uses.item ? itemIds[0] : null,
      order_channel: channel, valid_days_of_week: days as number[], valid_time_start: start, valid_time_end: end,
      first_order_only: body.first_order_only === true, stackable: body.stackable !== false,
      combines_with_codes: body.combines_with_codes === true,
      default_max_uses: maxUses as number,
    },
  }
}

/** The customer's ticket for a campaign, or for one still being typed. */
export function previewTicket(c: CampaignInput, expiresAt: string): WalletVoucher {
  return {
    id: 'preview', code: '000000000018', title: c.customer_title || 'Ticket title', subtitle: c.customer_subtitle || null,
    offerType: c.offer_type, benefit: benefitLabel(c), minOrderPence: c.min_order_pence, channel: c.order_channel,
    dealIds: c.applicable_deal_ids, limits: targetLabel(c), usesRemaining: c.default_max_uses, maxUses: c.default_max_uses,
    validFrom: new Date(0).toISOString(), expiresAt,
  }
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONDAY_FIRST = [1, 2, 3, 4, 5, 6, 0]
export const CAMPAIGN_DAYS = MONDAY_FIRST.map((id) => ({ id, label: DAYS[id] }))
export const pounds = (pence: number) => `£${(pence / 100).toFixed(2)}`

/** The rules in a line: "Min £15.00 · Collection only · Mon, Tue 12:00–17:00". */
export function ruleSummary(c: CampaignInput): string {
  const window = c.valid_time_start && c.valid_time_end ? `${c.valid_time_start.slice(0, 5)}–${c.valid_time_end.slice(0, 5)}` : ''
  const days = c.valid_days_of_week.length === 7 ? '' : MONDAY_FIRST.filter((d) => c.valid_days_of_week.includes(d)).map((d) => DAYS[d]).join(', ')
  return [
    c.min_order_pence > 0 ? `Min ${pounds(c.min_order_pence)}` : 'No minimum',
    c.max_discount_pence ? `Up to ${pounds(c.max_discount_pence)}` : '',
    targetLabel(c),
    c.order_channel === 'pickup' ? 'Collection only' : c.order_channel === 'delivery' ? 'Delivery only' : '',
    [days, window].filter(Boolean).join(' '),
    c.first_order_only ? 'First order only' : '',
    c.stackable ? '' : 'Not with other vouchers',
    c.combines_with_codes ? 'Combines with promo codes' : '',
    c.default_max_uses > 1 ? `${c.default_max_uses} uses per code` : '',
  ].filter(Boolean).join(' · ')
}
