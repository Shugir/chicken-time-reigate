/**
 * Draft state for SEO, AEO & GEO → meta tags, local profile and crawler
 * switches. Pure, so the save diff and the length guidance are testable.
 */
import { splitList, type MarketingSettings } from '@/lib/marketing-settings'

export const SEO_TEXT_KEYS = [
  'seo_home_title', 'seo_home_description',
  'seo_deals_title', 'seo_deals_description',
  'seo_menu_title', 'seo_menu_description',
  'business_summary', 'service_areas', 'price_range',
] as const
export type SeoTextKey = (typeof SEO_TEXT_KEYS)[number]

export const SEO_BOOL_KEYS = ['allow_ai_search_bots', 'allow_ai_training_bots', 'llms_txt_enabled'] as const
export type SeoBoolKey = (typeof SEO_BOOL_KEYS)[number]

export type SeoDraft = Record<SeoTextKey, string> & Record<SeoBoolKey, boolean> & { serves_cuisine: string }

export function seoDraftFromSettings(s: MarketingSettings): SeoDraft {
  const text = Object.fromEntries(SEO_TEXT_KEYS.map((k) => [k, s[k] ?? ''])) as Record<SeoTextKey, string>
  const bools = Object.fromEntries(SEO_BOOL_KEYS.map((k) => [k, s[k]])) as Record<SeoBoolKey, boolean>
  return { ...text, ...bools, serves_cuisine: s.serves_cuisine.join(', ') }
}

/** Only the fields that differ from the saved settings; blank text clears to null. */
export function buildSeoPatch(saved: MarketingSettings, draft: SeoDraft): Record<string, unknown> {
  const patch: Record<string, unknown> = {}
  for (const k of SEO_TEXT_KEYS) {
    const next = draft[k].trim()
    if (next !== (saved[k] ?? '')) patch[k] = next === '' ? null : next
  }
  for (const k of SEO_BOOL_KEYS) if (draft[k] !== saved[k]) patch[k] = draft[k]
  const cuisines = splitList(draft.serves_cuisine)
  if (cuisines.join('\n') !== saved.serves_cuisine.join('\n')) patch.serves_cuisine = cuisines
  return patch
}

/** Google's comfortable ranges: titles 50–60, descriptions 140–160 characters. */
export const TITLE_RANGE = [50, 60] as const
export const DESCRIPTION_RANGE = [140, 160] as const

export type LengthTone = 'empty' | 'short' | 'good' | 'long'

export function lengthTone(length: number, [min, max]: readonly [number, number]): LengthTone {
  if (length === 0) return 'empty'
  if (length < min) return 'short'
  if (length > max) return 'long'
  return 'good'
}
