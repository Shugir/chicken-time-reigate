import { describe, expect, it } from 'vitest'
import {
  GA4_RE,
  GTM_RE,
  hasAnyTracking,
  isAnalyticsEnabled,
  sanitizeGa4Id,
  sanitizeGtmId,
  sanitizePixelId,
  sanitizeTikTokId,
  TIKTOK_RE,
} from './analytics'

const EMPTY = { ga4_measurement_id: null, gtm_container_id: null, meta_pixel_id: null }

describe('isAnalyticsEnabled', () => {
  it('is false when every id is empty', () => {
    expect(isAnalyticsEnabled(EMPTY)).toBe(false)
  })

  it('is false for whitespace-only ids', () => {
    expect(isAnalyticsEnabled({ ...EMPTY, ga4_measurement_id: '   ' })).toBe(false)
  })

  it('is true when a GA4 id is set', () => {
    expect(isAnalyticsEnabled({ ...EMPTY, ga4_measurement_id: 'G-ABC123XYZ' })).toBe(true)
  })

  it('is true when only a Meta pixel is set', () => {
    expect(isAnalyticsEnabled({ ...EMPTY, meta_pixel_id: '1234567890' })).toBe(true)
  })

  it('is false for a malformed id, so no script loads on bad data', () => {
    expect(isAnalyticsEnabled({ ...EMPTY, ga4_measurement_id: 'UA-1234' })).toBe(false)
  })
})

describe('hasAnyTracking', () => {
  it('counts a GTM container as tracking', () => {
    expect(hasAnyTracking({ ...EMPTY, gtm_container_id: 'GTM-ABC123' })).toBe(true)
  })
})

describe('sanitize helpers', () => {
  it('returns null for a blank or invalid GA4 id', () => {
    expect(sanitizeGa4Id('')).toBeNull()
    expect(sanitizeGa4Id(null)).toBeNull()
    expect(sanitizeGa4Id('G-')).toBeNull()
  })

  it('returns the trimmed valid ids', () => {
    expect(sanitizeGa4Id(' G-ABC123XYZ ')).toBe('G-ABC123XYZ')
    expect(sanitizeGtmId('GTM-ABC123')).toBe('GTM-ABC123')
    expect(sanitizePixelId('1234567890')).toBe('1234567890')
  })

  it('exposes patterns that reject injection attempts', () => {
    expect(GA4_RE.test("G-ABC'><script>")).toBe(false)
    expect(GTM_RE.test('GTM-x"/>')).toBe(false)
  })
})

describe('TikTok pixel', () => {
  it('shares the admin validation pattern', async () => {
    const { TIKTOK_PIXEL_ID_PATTERN } = await import('@/lib/marketing-settings')
    expect(TIKTOK_RE.source).toBe(TIKTOK_PIXEL_ID_PATTERN.source)
  })

  it('accepts a trimmed uppercase id and rejects anything else', () => {
    expect(sanitizeTikTokId(' C4ABCDEFGHIJKLMNOPQR ')).toBe('C4ABCDEFGHIJKLMNOPQR')
    expect(sanitizeTikTokId('c4abcdefghijklmnopqr')).toBeNull()
    expect(sanitizeTikTokId("C4ABCDEFGHIJKLMNOP');x")).toBeNull()
    expect(sanitizeTikTokId('SHORT')).toBeNull()
    expect(sanitizeTikTokId(null)).toBeNull()
  })

  it('counts a TikTok pixel on its own as tracking', () => {
    expect(hasAnyTracking({ ...EMPTY, tiktok_pixel_id: 'C4ABCDEFGHIJKLMNOPQR' })).toBe(true)
    expect(hasAnyTracking({ ...EMPTY, tiktok_pixel_id: 'bad' })).toBe(false)
  })
})
