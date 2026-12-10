/**
 * Pure form logic for the admin Social & Tracking page: the editable draft, the
 * changed-keys patch, per-field validation (delegated to validateMarketingPatch
 * so the client and the API share one rule set) and the share-preview text.
 */
import {
  normalizeWhatsAppNumber,
  validateMarketingPatch,
  validateSocialUrl,
  SOCIAL_PLATFORMS,
  type MarketingSettings,
  type SocialPlatform,
} from '@/lib/marketing-settings'
import { truncate } from '@/lib/seo/metadata'

export const SOCIAL_TRACKING_TEXT_KEYS = [
  'facebook_url', 'instagram_url', 'tiktok_url', 'x_url', 'youtube_url',
  'whatsapp_number', 'whatsapp_message',
  'ga4_measurement_id', 'meta_pixel_id', 'tiktok_pixel_id', 'gtm_container_id', 'gsc_verification',
  'og_title', 'og_description', 'default_og_image_url',
] as const satisfies readonly (keyof MarketingSettings)[]

export const SOCIAL_TRACKING_BOOL_KEYS = [
  'whatsapp_enabled', 'whatsapp_show_floating',
] as const satisfies readonly (keyof MarketingSettings)[]

export type TextKey = (typeof SOCIAL_TRACKING_TEXT_KEYS)[number]
export type BoolKey = (typeof SOCIAL_TRACKING_BOOL_KEYS)[number]
export type SocialTrackingDraft = Record<TextKey, string> & Record<BoolKey, boolean>
export type DraftErrors = Partial<Record<TextKey, string>>

export function draftFromSettings(s: MarketingSettings): SocialTrackingDraft {
  const draft = {} as SocialTrackingDraft
  for (const k of SOCIAL_TRACKING_TEXT_KEYS) draft[k] = s[k] ?? ''
  for (const k of SOCIAL_TRACKING_BOOL_KEYS) draft[k] = s[k]
  return draft
}

const GSC_META = /content\s*=\s*["']([^"']*)["']/i

/**
 * Accepts either the bare Search Console token or the whole pasted
 * `<meta name="google-site-verification" content="…">` tag and returns the token.
 */
export function extractGscToken(input: string): string {
  const raw = input.trim()
  if (!raw.startsWith('<')) return raw
  return raw.match(GSC_META)?.[1].trim() ?? raw
}

const SOCIAL_BY_COLUMN = Object.fromEntries(
  (Object.entries(SOCIAL_PLATFORMS) as [SocialPlatform, (typeof SOCIAL_PLATFORMS)[SocialPlatform]][])
    .map(([platform, { column }]) => [column, platform]),
) as Record<string, SocialPlatform>

/**
 * The value the server would store for a draft field, so "07123…" vs a saved
 * "447123…" (or a pasted meta tag vs its token) does not count as a change.
 * Invalid input is passed through trimmed so the server can reject it.
 */
function storedForm(key: TextKey, value: string): string | null {
  const raw = key === 'gsc_verification' ? extractGscToken(value) : value.trim()
  if (!raw) return null
  const platform = SOCIAL_BY_COLUMN[key]
  if (platform) return validateSocialUrl(platform, raw) ?? raw
  if (key === 'whatsapp_number') return normalizeWhatsAppNumber(raw) ?? raw
  return raw
}

/**
 * Only the keys whose stored value would change. Blank text becomes null.
 * The saved side is normalised too, so legacy rows (a bare-host social URL, an
 * uppercase host, a whole <meta> tag in gsc_verification) do not open dirty.
 */
export function buildMarketingPatch(saved: MarketingSettings, draft: SocialTrackingDraft): Record<string, unknown> {
  const patch: Record<string, unknown> = {}
  for (const k of SOCIAL_TRACKING_TEXT_KEYS) {
    const next = storedForm(k, draft[k])
    if (next !== storedForm(k, saved[k] ?? '')) patch[k] = next
  }
  for (const k of SOCIAL_TRACKING_BOOL_KEYS) {
    if (draft[k] !== saved[k]) patch[k] = draft[k]
  }
  return patch
}

/** Per-field errors, using the API's own validator one key at a time. */
export function validateDraft(draft: SocialTrackingDraft): DraftErrors {
  const errors: DraftErrors = {}
  for (const k of SOCIAL_TRACKING_TEXT_KEYS) {
    const value = k === 'gsc_verification' ? extractGscToken(draft[k]) : draft[k]
    const result = validateMarketingPatch({ [k]: value })
    if (!result.ok) errors[k] = result.error
  }
  if (draft.whatsapp_enabled && !draft.whatsapp_number.trim() && !errors.whatsapp_number) {
    errors.whatsapp_number = 'Add a WhatsApp number to turn on chat'
  }
  return errors
}

/** "+44 7123 456789" for UK mobiles, otherwise "+<digits>"; null when invalid. */
export function formatWhatsAppPreview(value: string): string | null {
  const digits = normalizeWhatsAppNumber(value)
  if (!digits) return null
  if (digits.startsWith('44') && digits.length === 12) return `+44 ${digits.slice(2, 6)} ${digits.slice(6)}`
  return `+${digits}`
}

export const SITE_DEFAULT_TITLE = 'Chicken Time Reigate'
export const SITE_DEFAULT_DESCRIPTION =
  'Fresh, crispy chicken delivered fast in Reigate. Order burgers, wings, sides and drinks.'

const PREVIEW_TITLE_MAX = 65
const PREVIEW_DESCRIPTION_MAX = 110

function clip(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  const cut = truncate(clean, max)
  return cut.length < clean.length ? `${cut}…` : cut
}

/** Is this something an <img> can safely load: https URL or a site path. */
function previewImage(value: string): string | null {
  const v = value.trim()
  if (!v) return null
  return validateMarketingPatch({ default_og_image_url: v }).ok ? v : null
}

/** What a Facebook/WhatsApp link card would show, with site defaults for blanks. */
export function sharePreview(draft: Pick<SocialTrackingDraft, 'og_title' | 'og_description' | 'default_og_image_url'>) {
  return {
    title:       clip(draft.og_title.trim() || SITE_DEFAULT_TITLE, PREVIEW_TITLE_MAX),
    description: clip(draft.og_description.trim() || SITE_DEFAULT_DESCRIPTION, PREVIEW_DESCRIPTION_MAX),
    image:       previewImage(draft.default_og_image_url),
  }
}
