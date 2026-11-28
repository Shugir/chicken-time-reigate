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
  }
}

export const EDITABLE_MARKETING_KEYS = new Set([
  'legal_name', 'street_address', 'address_locality', 'address_region', 'postal_code',
  'address_country', 'latitude', 'longitude', 'phone', 'email', 'price_range',
  'serves_cuisine', 'menu_path', 'same_as', 'faq', 'seo_overrides',
  'default_og_image_url', 'robots_extra_disallow',
  'gsc_verification', 'ga4_measurement_id', 'gtm_container_id', 'meta_pixel_id',
])

export const GA4_ID_PATTERN   = /^G-[A-Z0-9]{4,16}$/
export const GTM_ID_PATTERN   = /^GTM-[A-Z0-9]{4,12}$/
export const PIXEL_ID_PATTERN = /^\d{5,20}$/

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

