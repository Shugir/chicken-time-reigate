/**
 * Analytics gating.
 *
 * Every tracking ID is optional. Nothing loads until an admin sets a valid ID,
 * and the cookie banner only appears when something is actually enabled. This
 * file is the single source of truth for that decision, shared by the banner,
 * the script loader and the Restaurant JSON-LD (for the Search Console tag).
 */

import { TIKTOK_PIXEL_ID_PATTERN } from '@/lib/marketing-settings'

export const GA4_RE   = /^G-[A-Z0-9]{4,16}$/
export const GTM_RE   = /^GTM-[A-Z0-9]{4,12}$/
export const PIXEL_RE = /^\d{5,20}$/
/** Same pattern the admin API validates with, so the two can never drift. */
export const TIKTOK_RE = TIKTOK_PIXEL_ID_PATTERN

export interface TrackingConfig {
  ga4_measurement_id?: string | null
  gtm_container_id?:   string | null
  meta_pixel_id?:      string | null
  tiktok_pixel_id?:    string | null
}

const clean = (value: string | null | undefined, pattern: RegExp): string | null => {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return pattern.test(trimmed) ? trimmed : null
}

export const sanitizeGa4Id   = (v: string | null | undefined) => clean(v, GA4_RE)
export const sanitizeGtmId   = (v: string | null | undefined) => clean(v, GTM_RE)
export const sanitizePixelId = (v: string | null | undefined) => clean(v, PIXEL_RE)
export const sanitizeTikTokId = (v: string | null | undefined) => clean(v, TIKTOK_RE)

/**
 * GTM counts as enabled too: a container can load tags of its own. A malformed
 * ID is treated as absent so a bad value can never inject a script.
 */
export function hasAnyTracking(config: TrackingConfig): boolean {
  return Boolean(
    sanitizeGa4Id(config.ga4_measurement_id) ||
    sanitizeGtmId(config.gtm_container_id) ||
    sanitizePixelId(config.meta_pixel_id) ||
    sanitizeTikTokId(config.tiktok_pixel_id),
  )
}

/** Convenience alias: analytics is enabled exactly when any tracking ID is valid. */
export function isAnalyticsEnabled(config: TrackingConfig): boolean {
  return hasAnyTracking(config)
}
