/**
 * Marketing, SEO and AEO settings.
 *
 * The pure normalization and validation helpers live here so both the API route
 * and the server reader share one definition of "valid". Only the two exported
 * functions at the bottom touch Supabase.
 *
 * Opening hours are NOT part of this table: store_settings owns them and the
 * Restaurant JSON-LD reads them from there.
 */

export interface FaqItem {
  question: string
  answer:   string
}

export interface SeoOverride {
  title?:       string
  description?: string
  ogImage?:     string
}

export interface MarketingSettings {
  legal_name:            string | null
  street_address:        string | null
  address_locality:      string | null
  address_region:        string | null
  postal_code:           string | null
  address_country:       string | null
  latitude:              number | null
  longitude:             number | null
  phone:                 string | null
  email:                 string | null
  price_range:           string | null
  serves_cuisine:        string[]
  menu_path:             string | null
  same_as:               string[]
  faq:                   FaqItem[]
  seo_overrides:         Record<string, SeoOverride>
  default_og_image_url:  string | null
  robots_extra_disallow: string[]
  gsc_verification:      string | null
  ga4_measurement_id:    string | null
  gtm_container_id:      string | null
  meta_pixel_id:         string | null
  facebook_url:          string | null
  instagram_url:         string | null
  tiktok_url:            string | null
  x_url:                 string | null
  youtube_url:           string | null
  whatsapp_enabled:      boolean
  whatsapp_number:       string | null
  whatsapp_message:      string | null
  whatsapp_show_floating: boolean
  tiktok_pixel_id:       string | null
  og_title:              string | null
  og_description:        string | null
  seo_home_title:        string | null
  seo_home_description:  string | null
  seo_menu_title:        string | null
  seo_menu_description:  string | null
  seo_deals_title:       string | null
  seo_deals_description: string | null
  business_summary:      string | null
  service_areas:         string | null
  allow_ai_search_bots:  boolean
  allow_ai_training_bots: boolean
  llms_txt_enabled:      boolean
}

export const DEFAULT_MARKETING_SETTINGS: MarketingSettings = {
  legal_name:            null,
  street_address:        null,
  address_locality:      'Reigate',
  address_region:        'Surrey',
  postal_code:           null,
  address_country:       'GB',
  latitude:              null,
  longitude:             null,
  phone:                 null,
  email:                 null,
  price_range:           '££',
  serves_cuisine:        ['Fried Chicken', 'Burgers', 'Fast Food'],
  menu_path:             '/order',
  same_as:               [],
  faq:                   [],
  seo_overrides:         {},
  default_og_image_url:  null,
  robots_extra_disallow: [],
  gsc_verification:      null,
  ga4_measurement_id:    null,
  gtm_container_id:      null,
  meta_pixel_id:         null,
  facebook_url:          null,
  instagram_url:         null,
  tiktok_url:            null,
  x_url:                 null,
  youtube_url:           null,
  whatsapp_enabled:      false,
  whatsapp_number:       null,
  whatsapp_message:      null,
  whatsapp_show_floating: true,
  tiktok_pixel_id:       null,
  og_title:              null,
  og_description:        null,
  seo_home_title:        null,
  seo_home_description:  null,
  seo_menu_title:        null,
  seo_menu_description:  null,
  seo_deals_title:       null,
  seo_deals_description: null,
  business_summary:      null,
  service_areas:         null,
  allow_ai_search_bots:  true,
  allow_ai_training_bots: false,
  llms_txt_enabled:      true,
}

/** Accepts anything from JSONB and returns only complete, trimmed pairs. */
export function normalizeFaq(value: unknown): FaqItem[] {
  if (!Array.isArray(value)) return []
  const out: FaqItem[] = []
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') continue
    const raw = entry as Record<string, unknown>
    const question = typeof raw.question === 'string' ? raw.question.trim() : ''
    const answer   = typeof raw.answer   === 'string' ? raw.answer.trim()   : ''
    if (!question || !answer) continue
    out.push({ question, answer })
  }
  return out
}

/** Splits a comma- or newline-separated admin field ("Reigate, Redhill, RH2") into trimmed, unique entries. */
export function splitList(value: string | null | undefined): string[] {
  if (!value) return []
  return [...new Set(value.split(/[,\n]/).map((s) => s.trim()).filter(Boolean))]
}

/** Accepts JSONB and returns only the routes that carry at least one value. */
export function normalizeOverrides(value: unknown): Record<string, SeoOverride> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const out: Record<string, SeoOverride> = {}
  for (const [route, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue
    const fields = raw as Record<string, unknown>
    const next: SeoOverride = {}
    for (const key of ['title', 'description', 'ogImage'] as const) {
      const v = fields[key]
      if (typeof v === 'string' && v.trim()) next[key] = v.trim()
    }
    if (Object.keys(next).length > 0) out[route] = next
  }
  return out
}

const text = (v: unknown): string | null =>
  typeof v === 'string' && v.trim() ? v.trim() : null

const number = (v: unknown): number | null => {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string' && v.trim() && Number.isFinite(Number(v))) return Number(v)
  return null
}

const stringList = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '').map((x) => x.trim()) : []

const bool = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback)

/** Maps a marketing_settings row onto the typed shape, filling defaults. */
export function normalizeMarketingRow(row: Record<string, unknown> | null): MarketingSettings {
  if (!row) return { ...DEFAULT_MARKETING_SETTINGS }
  return {
    legal_name:            text(row.legal_name),
    street_address:        text(row.street_address),
    address_locality:      text(row.address_locality) ?? DEFAULT_MARKETING_SETTINGS.address_locality,
    address_region:        text(row.address_region) ?? DEFAULT_MARKETING_SETTINGS.address_region,
    postal_code:           text(row.postal_code),
    address_country:       text(row.address_country) ?? DEFAULT_MARKETING_SETTINGS.address_country,
    latitude:              number(row.latitude),
    longitude:             number(row.longitude),
    phone:                 text(row.phone),
    email:                 text(row.email),
    price_range:           text(row.price_range) ?? DEFAULT_MARKETING_SETTINGS.price_range,
    serves_cuisine:        stringList(row.serves_cuisine),
    menu_path:             text(row.menu_path) ?? DEFAULT_MARKETING_SETTINGS.menu_path,
    same_as:               stringList(row.same_as),
    faq:                   normalizeFaq(row.faq),
    seo_overrides:         normalizeOverrides(row.seo_overrides),
    default_og_image_url:  text(row.default_og_image_url),
    robots_extra_disallow: stringList(row.robots_extra_disallow),
    gsc_verification:      text(row.gsc_verification),
    ga4_measurement_id:    text(row.ga4_measurement_id),
    gtm_container_id:      text(row.gtm_container_id),
    meta_pixel_id:         text(row.meta_pixel_id),
    facebook_url:          text(row.facebook_url),
    instagram_url:         text(row.instagram_url),
    tiktok_url:            text(row.tiktok_url),
    x_url:                 text(row.x_url),
    youtube_url:           text(row.youtube_url),
    whatsapp_enabled:      bool(row.whatsapp_enabled, DEFAULT_MARKETING_SETTINGS.whatsapp_enabled),
    whatsapp_number:       text(row.whatsapp_number),
    whatsapp_message:      text(row.whatsapp_message),
    whatsapp_show_floating: bool(row.whatsapp_show_floating, DEFAULT_MARKETING_SETTINGS.whatsapp_show_floating),
    tiktok_pixel_id:       text(row.tiktok_pixel_id),
    og_title:              text(row.og_title),
    og_description:        text(row.og_description),
    seo_home_title:        text(row.seo_home_title),
    seo_home_description:  text(row.seo_home_description),
    seo_menu_title:        text(row.seo_menu_title),
    seo_menu_description:  text(row.seo_menu_description),
    seo_deals_title:       text(row.seo_deals_title),
    seo_deals_description: text(row.seo_deals_description),
    business_summary:      text(row.business_summary),
    service_areas:         text(row.service_areas),
    allow_ai_search_bots:  bool(row.allow_ai_search_bots, DEFAULT_MARKETING_SETTINGS.allow_ai_search_bots),
    allow_ai_training_bots: bool(row.allow_ai_training_bots, DEFAULT_MARKETING_SETTINGS.allow_ai_training_bots),
    llms_txt_enabled:      bool(row.llms_txt_enabled, DEFAULT_MARKETING_SETTINGS.llms_txt_enabled),
  }
}

export const EDITABLE_MARKETING_KEYS = new Set([
  'legal_name', 'street_address', 'address_locality', 'address_region', 'postal_code',
  'address_country', 'latitude', 'longitude', 'phone', 'email', 'price_range',
  'serves_cuisine', 'menu_path', 'same_as', 'faq', 'seo_overrides',
  'default_og_image_url', 'robots_extra_disallow',
  'gsc_verification', 'ga4_measurement_id', 'gtm_container_id', 'meta_pixel_id',
  'facebook_url', 'instagram_url', 'tiktok_url', 'x_url', 'youtube_url',
  'whatsapp_enabled', 'whatsapp_number', 'whatsapp_message', 'whatsapp_show_floating',
  'tiktok_pixel_id', 'og_title', 'og_description',
  'seo_home_title', 'seo_home_description', 'seo_menu_title', 'seo_menu_description',
  'seo_deals_title', 'seo_deals_description', 'business_summary', 'service_areas',
  'allow_ai_search_bots', 'allow_ai_training_bots', 'llms_txt_enabled',
])

export const GA4_ID_PATTERN   = /^G-[A-Z0-9]{4,16}$/
export const GTM_ID_PATTERN   = /^GTM-[A-Z0-9]{4,12}$/
export const PIXEL_ID_PATTERN = /^\d{5,20}$/
/** TikTok pixel IDs are uppercase alphanumeric, typically 20 chars. */
export const TIKTOK_PIXEL_ID_PATTERN = /^[A-Z0-9]{16,24}$/
/** Bare Google Search Console token: the content="" of the verification meta tag. */
export const GSC_TOKEN_PATTERN = /^[A-Za-z0-9_-]{10,100}$/

export const SOCIAL_PLATFORMS = {
  facebook:  { label: 'Facebook',  column: 'facebook_url',  hosts: ['facebook.com', 'fb.com'] },
  instagram: { label: 'Instagram', column: 'instagram_url', hosts: ['instagram.com'] },
  tiktok:    { label: 'TikTok',    column: 'tiktok_url',    hosts: ['tiktok.com'] },
  x:         { label: 'X',         column: 'x_url',         hosts: ['x.com', 'twitter.com'] },
  youtube:   { label: 'YouTube',   column: 'youtube_url',   hosts: ['youtube.com', 'youtu.be'] },
} as const

export type SocialPlatform = keyof typeof SOCIAL_PLATFORMS
type SocialColumn = (typeof SOCIAL_PLATFORMS)[SocialPlatform]['column']

const SOCIAL_ENTRIES = Object.entries(SOCIAL_PLATFORMS) as [SocialPlatform, (typeof SOCIAL_PLATFORMS)[SocialPlatform]][]
const SOCIAL_COLUMNS = SOCIAL_ENTRIES.map(([, p]) => p.column) as SocialColumn[]

const SOCIAL_URL_MAX = 300

/**
 * Returns the normalised URL when `value` is an https link on the platform's own
 * host (or a subdomain such as www./m.), otherwise null. No credentials, no
 * explicit port, no characters that could break out of an HTML attribute.
 */
export function validateSocialUrl(platform: SocialPlatform, value: unknown): string | null {
  if (typeof value !== 'string') return null
  const raw = value.trim()
  if (!raw || raw.length > SOCIAL_URL_MAX || /[\s"'<>`\\]/.test(raw)) return null
  let url: URL
  try { url = new URL(raw) } catch { return null }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null
  const host = url.hostname.toLowerCase()
  const allowed = SOCIAL_PLATFORMS[platform].hosts.some((h) => host === h || host.endsWith(`.${h}`))
  if (!allowed) return null
  return url.href.length <= SOCIAL_URL_MAX ? url.href : null
}

/** Which platform a URL belongs to, if any (first match in SOCIAL_PLATFORMS order). */
function socialPlatformOf(value: string): SocialPlatform | null {
  return SOCIAL_ENTRIES.find(([key]) => validateSocialUrl(key, value) !== null)?.[0] ?? null
}

/**
 * Normalises a WhatsApp number to international digits (wa.me form), or null.
 * Accepts spaces, dashes, brackets, a leading +, 00, and the UK "+44 (0)" and
 * national "07…" forms.
 */
export function normalizeWhatsAppNumber(value: unknown): string | null {
  if (typeof value !== 'string') return null
  let digits = value.trim().replace(/[\s().-]/g, '')
  if (digits.startsWith('+')) digits = digits.slice(1)
  else if (digits.startsWith('00')) digits = digits.slice(2)
  if (!/^\d+$/.test(digits)) return null
  if (digits.startsWith('440')) digits = `44${digits.slice(3)}`
  else if (digits.startsWith('0')) digits = `44${digits.slice(1)}`
  return /^\d{10,15}$/.test(digits) ? digits : null
}

/** Every nullable text column: blank strings are stored as null. */
const NULLABLE_TEXT_KEYS = [
  'legal_name', 'street_address', 'address_locality', 'address_region', 'postal_code',
  'address_country', 'phone', 'email', 'price_range', 'menu_path', 'default_og_image_url',
  'gsc_verification', 'ga4_measurement_id', 'gtm_container_id', 'meta_pixel_id',
  ...SOCIAL_COLUMNS, 'whatsapp_number', 'whatsapp_message', 'tiktok_pixel_id',
  'og_title', 'og_description', 'seo_home_title', 'seo_home_description', 'seo_menu_title',
  'seo_menu_description', 'seo_deals_title', 'seo_deals_description', 'business_summary', 'service_areas',
]

const BOOLEAN_KEYS = [
  'whatsapp_enabled', 'whatsapp_show_floating', 'allow_ai_search_bots', 'allow_ai_training_bots', 'llms_txt_enabled',
]

const BOOLEAN_LABELS: Record<string, string> = {
  whatsapp_enabled:       'WhatsApp chat',
  whatsapp_show_floating: 'Floating WhatsApp button',
  allow_ai_search_bots:   'AI search crawlers',
  allow_ai_training_bots: 'AI training crawlers',
  llms_txt_enabled:       'llms.txt',
}

const TEXT_LIMITS: Record<string, [label: string, max: number]> = {
  og_title:              ['Share title', 90],
  og_description:        ['Share description', 200],
  whatsapp_message:      ['WhatsApp message', 500],
  seo_home_title:        ['Home page title', 70],
  seo_menu_title:        ['Menu page title', 70],
  seo_deals_title:       ['Deals page title', 70],
  seo_home_description:  ['Home page description', 170],
  seo_menu_description:  ['Menu page description', 170],
  seo_deals_description: ['Deals page description', 170],
  business_summary:      ['Business summary', 1000],
  service_areas:         ['Service areas', 500],
}

/** Human label for error messages: known labels first, else "postal_code" -> "Postal code". */
function fieldLabel(key: string): string {
  const social = SOCIAL_ENTRIES.find(([, p]) => p.column === key)?.[1].label
  if (social) return `${social} link`
  const known = TEXT_LIMITS[key]?.[0] ?? BOOLEAN_LABELS[key]
  if (known) return known
  const words = key.replace(/_/g, ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

export type PatchResult =
  | { ok: true; patch: Record<string, unknown> }
  | { ok: false; error: string }

/**
 * Validates an admin PATCH body. Unknown keys are rejected outright (same
 * contract as the store_settings route) so a typo fails loudly instead of
 * being silently ignored.
 */
export function validateMarketingPatch(body: unknown): PatchResult {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Invalid body' }
  }
  const entries = Object.entries(body as Record<string, unknown>)
  if (entries.length === 0) return { ok: false, error: 'Nothing to save' }

  for (const [key] of entries) {
    if (!EDITABLE_MARKETING_KEYS.has(key)) return { ok: false, error: `Unknown setting: ${key}` }
  }

  const patch: Record<string, unknown> = Object.fromEntries(entries)

  for (const key of NULLABLE_TEXT_KEYS) {
    if (!(key in patch) || patch[key] === null) continue
    if (typeof patch[key] !== 'string') return { ok: false, error: `${fieldLabel(key)} must be text` }
    patch[key] = (patch[key] as string).trim() || null
  }
  for (const key of BOOLEAN_KEYS) {
    if (key in patch && typeof patch[key] !== 'boolean') return { ok: false, error: `${fieldLabel(key)} must be on or off` }
  }
  for (const [key, [label, max]] of Object.entries(TEXT_LIMITS)) {
    if (typeof patch[key] === 'string' && (patch[key] as string).length > max) {
      return { ok: false, error: `${label} must be ${max} characters or fewer` }
    }
  }

  for (const [platform, { label, column }] of SOCIAL_ENTRIES) {
    if (typeof patch[column] !== 'string') continue
    const url = validateSocialUrl(platform, patch[column])
    if (!url) return { ok: false, error: `${label} link must be an https:// address on ${SOCIAL_PLATFORMS[platform].hosts.join(' or ')}` }
    patch[column] = url
  }
  if (typeof patch.whatsapp_number === 'string') {
    const digits = normalizeWhatsAppNumber(patch.whatsapp_number)
    if (!digits) return { ok: false, error: 'WhatsApp number must be a phone number with 10 to 15 digits, e.g. 07… or +44…' }
    patch.whatsapp_number = digits
  }
  if (typeof patch.tiktok_pixel_id === 'string' && !TIKTOK_PIXEL_ID_PATTERN.test(patch.tiktok_pixel_id)) {
    return { ok: false, error: 'TikTok pixel ID must be 16 to 24 capital letters or digits' }
  }
  if (typeof patch.gsc_verification === 'string' && !GSC_TOKEN_PATTERN.test(patch.gsc_verification)) {
    return { ok: false, error: 'Google verification must be the token only (the content="…" value), 10 to 100 letters, digits, _ or -' }
  }
  if (typeof patch.default_og_image_url === 'string') {
    const v = patch.default_og_image_url
    const relative = v.startsWith('/') && !v.startsWith('//') && !/[\s"'<>\\]/.test(v)
    let https = false
    try { https = new URL(v).protocol === 'https:' && !/[\s"'<>\\]/.test(v) } catch { /* not absolute */ }
    if (!relative && !https) return { ok: false, error: 'Share image must be an https:// URL or a site path starting with /' }
  }
  if ('same_as' in patch) {
    const list = patch.same_as
    if (!Array.isArray(list) || list.some((x) => typeof x !== 'string')) {
      return { ok: false, error: 'same_as must be a list of profile URLs' }
    }
    patch.same_as = stringList(list)
  }

  if ('ga4_measurement_id' in patch && patch.ga4_measurement_id) {
    if (typeof patch.ga4_measurement_id !== 'string' || !GA4_ID_PATTERN.test(patch.ga4_measurement_id.trim())) {
      return { ok: false, error: 'GA4 measurement ID must look like G-XXXXXXXXXX' }
    }
    patch.ga4_measurement_id = (patch.ga4_measurement_id as string).trim()
  }
  if ('gtm_container_id' in patch && patch.gtm_container_id) {
    if (typeof patch.gtm_container_id !== 'string' || !GTM_ID_PATTERN.test(patch.gtm_container_id.trim())) {
      return { ok: false, error: 'GTM container ID must look like GTM-XXXXXX' }
    }
    patch.gtm_container_id = (patch.gtm_container_id as string).trim()
  }
  if ('meta_pixel_id' in patch && patch.meta_pixel_id) {
    if (typeof patch.meta_pixel_id !== 'string' || !PIXEL_ID_PATTERN.test(patch.meta_pixel_id.trim())) {
      return { ok: false, error: 'Meta pixel ID must be digits only' }
    }
    patch.meta_pixel_id = (patch.meta_pixel_id as string).trim()
  }

  if ('faq' in patch) {
    const faq = patch.faq
    if (!Array.isArray(faq)) return { ok: false, error: 'FAQ must be a list' }
    const bad = faq.some(
      (f) => !f || typeof f !== 'object' ||
        typeof (f as Record<string, unknown>).question !== 'string' ||
        typeof (f as Record<string, unknown>).answer !== 'string',
    )
    if (bad) return { ok: false, error: 'Every FAQ entry needs a question and an answer' }
    patch.faq = normalizeFaq(faq)
  }

  if ('seo_overrides' in patch) {
    const overrides = patch.seo_overrides
    if (!overrides || typeof overrides !== 'object' || Array.isArray(overrides)) {
      return { ok: false, error: 'SEO overrides must be an object keyed by route' }
    }
    const bad = Object.values(overrides as Record<string, unknown>).some(
      (v) => !v || typeof v !== 'object' || Array.isArray(v),
    )
    if (bad) return { ok: false, error: 'Each SEO override must be an object' }
    patch.seo_overrides = normalizeOverrides(overrides)
  }

  if ('latitude' in patch && patch.latitude !== null && patch.latitude !== '') {
    const lat = number(patch.latitude)
    if (lat === null || lat < -90 || lat > 90) return { ok: false, error: 'Latitude must be between -90 and 90' }
    patch.latitude = lat
  }
  if ('longitude' in patch && patch.longitude !== null && patch.longitude !== '') {
    const lng = number(patch.longitude)
    if (lng === null || lng < -180 || lng > 180) return { ok: false, error: 'Longitude must be between -180 and 180' }
    patch.longitude = lng
  }

  return { ok: true, patch }
}

/**
 * Keeps the five social columns and `same_as` describing the same profiles, so
 * JSON-LD and the storefront icons never disagree.
 *
 * - Patch touches any social column: same_as = the non-null social URLs (platform
 *   order) + existing non-social entries.
 * - Patch touches only same_as: each social column = its first matching entry, or null.
 *
 * Expects an already-validated patch.
 */
export function syncSameAs(
  patch: Record<string, unknown>,
  current: Pick<MarketingSettings, SocialColumn | 'same_as'>,
): Record<string, unknown> {
  const touchesSocial = SOCIAL_COLUMNS.some((c) => c in patch)
  const baseSameAs = 'same_as' in patch ? stringList(patch.same_as) : current.same_as

  if (touchesSocial) {
    const socials = SOCIAL_COLUMNS
      .map((c) => (c in patch ? patch[c] : current[c]))
      .filter((v): v is string => typeof v === 'string' && v !== '')
    const others = baseSameAs.filter((v) => socialPlatformOf(v) === null)
    return { ...patch, same_as: [...new Set([...socials, ...others])] }
  }

  if ('same_as' in patch) {
    const next: Record<string, unknown> = { ...patch, same_as: [...new Set(baseSameAs)] }
    for (const [platform, { column }] of SOCIAL_ENTRIES) {
      next[column] = baseSameAs.map((v) => validateSocialUrl(platform, v)).find((v) => v !== null) ?? null
    }
    return next
  }

  return patch
}
