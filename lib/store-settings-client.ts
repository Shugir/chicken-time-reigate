'use client'

import type { OrderMode } from '@/lib/order-mode'
import type { BusinessHours } from '@/lib/store-status'

/**
 * One shared read of `GET /api/store-settings` per page load.
 *
 * The storefront chrome mounts several components at once that each need store settings
 * for a different reason — the closed banner wants `isCurrentlyOpen`, the footer wants
 * address and hours, the maintenance banner wants `maintenance_mode`, the deal shell
 * wants the open flag. Before this module each one ran its own `fetch` on mount, so
 * `/deals` alone issued four identical round trips to the same endpoint and the server
 * answered with four identical `store_settings` reads.
 *
 * The promise itself is cached rather than the JSON, so callers that mount in the same
 * tick share a single in-flight request instead of racing each other.
 *
 * It deliberately does NOT persist across navigations: the cache is only ever the
 * duration of one document, so a hard navigation always re-reads. The TTL exists for
 * client-side transitions, where the module survives but the data may be minutes old.
 */

/** Shape returned by `GET /api/store-settings`, as far as the storefront chrome cares. */
export interface StoreSettingsSnapshot {
  is_open?:                  boolean | null
  isCurrentlyOpen?:          boolean
  closedUntil?:              string | null
  closedReason?:             string
  openUntil?:                string | null
  prep_time_minutes?:        number | null
  is_accepting_orders?:      boolean | null
  order_mode?:               OrderMode | null
  contact_email?:            string | null
  contact_phone?:            string | null
  store_address?:            string | null
  business_hours?:           BusinessHours | null
  show_vat?:                 boolean | null
  vat_rate?:                 number | string | null
  vat_number?:               string | null
  logo_url?:                 string | null
  maintenance_mode?:         boolean | null
  maintenance_message?:      string | null
  maintenance_eta?:          string | null
}

/** How long a settled result is reused for a client-side transition. */
const TTL_MS = 30_000

const ENDPOINT = '/api/store-settings'

let inFlight: Promise<StoreSettingsSnapshot | null> | null = null
let settled: { at: number; value: StoreSettingsSnapshot | null } | null = null

async function load(): Promise<StoreSettingsSnapshot | null> {
  try {
    const res = await fetch(ENDPOINT)
    if (!res.ok) return null
    return (await res.json()) as StoreSettingsSnapshot
  } catch {
    // Settings never being available must not break a page: every caller has a fallback.
    return null
  }
}

/**
 * Store settings for this page load, fetched at most once.
 *
 * Pass `{ force: true }` where the value is acted on rather than displayed and the
 * component needs a guaranteed fresh read (the maintenance banner checks whether the
 * shop is closed *right now*). Callers that only render data can use the default.
 */
export function getStoreSettings(options: { force?: boolean } = {}): Promise<StoreSettingsSnapshot | null> {
  if (options.force) {
    // Bypass the TTL but still join an identical in-flight request.
    if (inFlight) return inFlight
    inFlight = load().then((value) => {
      settled = { at: Date.now(), value }
      inFlight = null
      return value
    })
    return inFlight
  }

  if (settled && Date.now() - settled.at < TTL_MS) return Promise.resolve(settled.value)
  if (inFlight) return inFlight

  inFlight = load().then((value) => {
    settled = { at: Date.now(), value }
    inFlight = null
    return value
  })
  return inFlight
}

/** Drop the cached value. Used by tests and after a save that changes store settings. */
export function resetStoreSettingsCache() {
  inFlight = null
  settled = null
}
