// Booklets: two to four offers handed out together, each with its own dates. Pure and shared
// by the builder, its API, the print sheets and the email.

import { addDays, londonDayStartIso, nextYmd } from '@/lib/reports/periods'
import { isUuid, ruleSummary, type CampaignInput } from './campaign'
import { benefitLabel } from './wallet'

export const MIN_SLOTS = 2
export const MAX_SLOTS = 4

/** Header colours. Each carries white text. */
export const BOOKLET_THEMES = [
  { id: 'brand_red', label: 'New Chicken Time red', color: '#C60025' },
  { id: 'charcoal', label: 'Charcoal', color: '#231F1F' },
  { id: 'forest', label: 'Festive green', color: '#14532D' },
] as const
export type BookletTheme = (typeof BOOKLET_THEMES)[number]['id']
export const themeColor = (key: string) => (BOOKLET_THEMES.find((t) => t.id === key) ?? BOOKLET_THEMES[0]).color

export interface BookletSlot {
  campaign_id: string
  label: string | null
  /** Days after the first day of the booklet. */
  start_offset_days: number
  duration_days: number
}

/** What a printed or emailed booklet says about itself. */
export interface BookletCover {
  title: string
  subtitle: string | null
  headline_savings_text: string | null
  theme_key: string
  footer_terms: string | null
}
export interface BookletInput extends BookletCover {
  is_active: boolean
  slots: BookletSlot[]
}
export interface Booklet extends BookletInput {
  id: string
  /** Batches already issued from it. */
  batches: number
}

export type BookletCheck = { ok: true; value: BookletInput } | { ok: false; field: string; error: string }

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
const days = (v: unknown, min: number): v is number => Number.isInteger(v) && (v as number) >= min && (v as number) <= 365

export function checkBooklet(body: Record<string, unknown>): BookletCheck {
  const no = (field: string, error: string): BookletCheck => ({ ok: false, field, error })
  const title = text(body.title)
  if (!title || title.length > 60) return no('title', 'Give the booklet a title of up to 60 characters.')
  const subtitle = text(body.subtitle)
  if (subtitle.length > 100) return no('subtitle', 'Keep the subtitle to 100 characters.')
  const headline = text(body.headline_savings_text)
  if (headline.length > 24) return no('headline_savings_text', 'Keep the savings headline to 24 characters.')
  const theme = BOOKLET_THEMES.find((t) => t.id === body.theme_key)?.id
  if (!theme) return no('theme_key', 'Choose a colour.')
  const terms = text(body.footer_terms)
  if (terms.length > 300) return no('footer_terms', 'Keep the terms to 300 characters.')

  const asked = Array.isArray(body.slots) ? body.slots : []
  if (asked.length < MIN_SLOTS || asked.length > MAX_SLOTS) return no('slots', `A booklet needs ${MIN_SLOTS} to ${MAX_SLOTS} vouchers.`)
  const slots: BookletSlot[] = []
  for (const [i, raw] of asked.entries()) {
    const slot = (raw ?? {}) as Record<string, unknown>
    const label = text(slot.label)
    if (!isUuid(slot.campaign_id)) return no(`slot-${i}-campaign`, `Choose a campaign for voucher ${i + 1}.`)
    if (label.length > 20) return no(`slot-${i}-label`, 'Keep the label to 20 characters.')
    if (!days(slot.start_offset_days, 0)) return no(`slot-${i}-start`, 'Enter 0 to 365 days.')
    if (!days(slot.duration_days, 1)) return no(`slot-${i}-duration`, 'Enter 1 to 365 days.')
    slots.push({ campaign_id: slot.campaign_id, label: label || null, start_offset_days: slot.start_offset_days, duration_days: slot.duration_days })
  }
  return {
    ok: true,
    value: {
      title, subtitle: subtitle || null, headline_savings_text: headline || null, theme_key: theme,
      footer_terms: terms || null, is_active: body.is_active !== false, slots,
    },
  }
}

/** The first and last London day of a slot, in a booklet that starts on `start`. */
export function slotDays(slot: Pick<BookletSlot, 'start_offset_days' | 'duration_days'>, start: string) {
  const from = addDays(start, slot.start_offset_days)
  return { from, until: addDays(from, slot.duration_days - 1) }
}

/** From the start of the first day to the last second of the last one, on the shop's clock. */
export const validityWindow = (from: string, until: string) => ({
  validFrom: londonDayStartIso(from),
  expiresAt: new Date(Date.parse(londonDayStartIso(nextYmd(until))) - 1000).toISOString(),
})

/** One voucher as a tear-off strip on paper or a card in an email. */
export interface Strip {
  code: string
  badge: string | null
  /** "£5 OFF", "FREE DELIVERY". */
  value: string
  /** Null when it would only repeat the value. */
  title: string | null
  subtitle: string | null
  validFrom: string
  expiresAt: string
  rules: string
}

export function toStrip(campaign: CampaignInput, v: { code: string; label: string | null; validFrom: string; expiresAt: string }): Strip {
  const value = (campaign.offer_type === 'free_item' ? 'Free item' : benefitLabel(campaign)).toUpperCase()
  return {
    code: v.code, badge: v.label, value,
    title: campaign.customer_title.trim().toUpperCase() === value ? null : campaign.customer_title,
    subtitle: campaign.customer_subtitle, validFrom: v.validFrom, expiresAt: v.expiresAt,
    // Uses per code are set by the batch, and mean nothing to the customer.
    rules: ruleSummary({ ...campaign, default_max_uses: 1 }),
  }
}

const SAMPLE_CODE = '000000000018'
/** The strips of a booklet still being built, as if it were issued on `start`. Unfinished slots are left out. */
export function previewStrips(slots: BookletSlot[], campaigns: (CampaignInput & { id: string })[], start: string): Strip[] {
  return slots.flatMap((slot) => {
    const campaign = campaigns.find((c) => c.id === slot.campaign_id)
    if (!campaign || !days(slot.start_offset_days, 0) || !days(slot.duration_days, 1)) return []
    const { from, until } = slotDays(slot, start)
    return [toStrip(campaign, { code: SAMPLE_CODE, label: slot.label?.trim() || null, ...validityWindow(from, until) })]
  })
}

export const voucherUrl = (code: string) => `https://newchickentime.com/?voucher=${code}`

const ukDay = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/London' })
export const validityText = (s: Pick<Strip, 'validFrom' | 'expiresAt'>) => {
  const [from, until] = [ukDay(s.validFrom), ukDay(s.expiresAt)]
  return from === until ? `Valid ${from} only` : `Valid ${from} – ${until}`
}

export const STANDARD_TERMS = 'Each voucher can be used once per order. Some cannot be combined with other vouchers. Vouchers have no cash value.'
