/**
 * Server-side reads of the marketing settings.
 *
 * Kept apart from lib/marketing-settings.ts so the pure normalisation and
 * validation stay importable by tests and by client components without pulling
 * in the Supabase service client.
 */

import { supabaseAdmin } from './supabase-admin'
import {
  DEFAULT_MARKETING_SETTINGS,
  normalizeMarketingRow,
  type MarketingSettings,
} from './marketing-settings'
import type { BusinessHours } from './store-status'
import { isDealLive } from './deal-engine'

/**
 * Reads the singleton row. Never throws: a missing table (migration not yet
 * applied) or a query error both return defaults, so metadata generation can
 * never 500 the storefront.
 */
export async function getMarketingSettings(): Promise<MarketingSettings> {
  try {
    const { data, error } = await supabaseAdmin
      .from('marketing_settings')
      .select('*')
      .eq('id', 1)
      .maybeSingle()

    if (error || !data) return { ...DEFAULT_MARKETING_SETTINGS }
    return normalizeMarketingRow(data as Record<string, unknown>)
  } catch {
    return { ...DEFAULT_MARKETING_SETTINGS }
  }
}

/**
 * Strict read for write paths: a failed or missing read is reported, never
 * replaced by defaults, so a PATCH cannot rebuild data from an empty baseline.
 */
export async function getMarketingSettingsStrict(): Promise<
  { ok: true; data: MarketingSettings } | { ok: false; error: string }
> {
  try {
    const { data, error } = await supabaseAdmin
      .from('marketing_settings')
      .select('*')
      .eq('id', 1)
      .maybeSingle()

    if (error) return { ok: false, error: error.message }
    if (!data) return { ok: false, error: 'Marketing settings row is missing' }
    return { ok: true, data: normalizeMarketingRow(data as Record<string, unknown>) }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Could not read marketing settings' }
  }
}

/**
 * The store_settings fields the Restaurant schema and the footer need.
 * Opening hours live here, not in marketing_settings: one source of truth.
 */
export interface StoreBasics {
  store_address:  string | null
  contact_phone:  string | null
  contact_email:  string | null
  business_hours: BusinessHours | null
  logo_url:       string | null
  show_vat?:      boolean | null
  vat_rate?:      number | string | null
  vat_number?:    string | null
}

export async function getStoreBasics(): Promise<StoreBasics> {
  const fallback: StoreBasics = {
    store_address: null,
    contact_phone: null,
    contact_email: null,
    business_hours: null,
    logo_url: null,
  }
  try {
    const { data, error } = await supabaseAdmin
      .from('store_settings')
      .select('store_address, contact_phone, contact_email, business_hours, logo_url, show_vat, vat_rate, vat_number')
      .eq('id', 1)
      .maybeSingle()
    if (error || !data) return fallback
    return { ...fallback, ...(data as Partial<StoreBasics>) }
  } catch {
    return fallback
  }
}

export async function updateMarketingSettings(
  patch: Record<string, unknown>,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { error } = await supabaseAdmin
    .from('marketing_settings')
    .update(patch)
    .eq('id', 1)

  if (error) return { ok: false, error: error.message }
  return { ok: true }
}

/**
 * Fallback chain for the business identity: a marketing_settings field wins,
 * otherwise the matching store_settings value, otherwise nothing.
 */
export function resolveBusinessIdentity(
  marketing: MarketingSettings,
  store: StoreBasics,
) {
  return {
    address: marketing.street_address ?? store.store_address,
    phone:   marketing.phone ?? store.contact_phone,
    email:   marketing.email ?? store.contact_email,
    hours:   store.business_hours,
  }
}

export interface DealOption {
  id:   string
  name: string
}

/**
 * Live deals for the admin promo-link picker: the same filter as the storefront
 * list (GET /api/deals/active), id and name only. Never throws: on any failure
 * the picker simply offers the fixed destinations.
 */
export async function getActiveDealOptions(): Promise<DealOption[]> {
  try {
    const { data, error } = await supabaseAdmin
      .from('deals')
      .select('id, name, is_active, available_from, available_until')
      .eq('is_active', true)
      .order('created_at', { ascending: false })
    if (error || !data) return []
    return data
      .filter((d) => isDealLive(d))
      .map((d) => ({ id: String(d.id), name: String(d.name) }))
  } catch {
    return []
  }
}
