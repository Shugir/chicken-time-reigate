import { describe, expect, it } from 'vitest'
import {
  DEFAULT_MARKETING_SETTINGS,
  normalizeFaq,
  normalizeOverrides,
  normalizeMarketingRow,
  validateMarketingPatch,
} from './marketing-settings'

describe('normalizeFaq', () => {
  it('keeps well-formed question/answer pairs', () => {
    const faq = normalizeFaq([
      { question: 'Do you deliver?', answer: 'Yes, within 3 miles.' },
      { question: ' Is it halal? ', answer: ' Yes. ' },
    ])
    expect(faq).toEqual([
      { question: 'Do you deliver?', answer: 'Yes, within 3 miles.' },
      { question: 'Is it halal?', answer: 'Yes.' },
    ])
  })

  it('drops entries missing a question or an answer', () => {
    const faq = normalizeFaq([
      { question: 'Only a question', answer: '' },
      { question: '', answer: 'Only an answer' },
      { question: 'Complete', answer: 'Kept' },
    ])
    expect(faq).toEqual([{ question: 'Complete', answer: 'Kept' }])
  })

  it('returns an empty array for non-array input', () => {
    expect(normalizeFaq(null)).toEqual([])
    expect(normalizeFaq({ question: 'x', answer: 'y' })).toEqual([])
    expect(normalizeFaq('nope')).toEqual([])
  })
})

describe('normalizeOverrides', () => {
  it('keeps only non-empty string fields per route', () => {
    const overrides = normalizeOverrides({
      '/deals': { title: 'Deals in Reigate', description: '', ogImage: 'x.jpg' },
      '/order': { title: '   ', description: 'Fresh menu' },
    })
    expect(overrides).toEqual({
      '/deals': { title: 'Deals in Reigate', ogImage: 'x.jpg' },
      '/order': { description: 'Fresh menu' },
    })
  })

  it('drops routes whose overrides are all blank', () => {
    expect(normalizeOverrides({ '/about': { title: '', description: '' } })).toEqual({})
  })

  it('returns an empty object for non-object input', () => {
    expect(normalizeOverrides(null)).toEqual({})
    expect(normalizeOverrides([])).toEqual({})
  })
})

describe('normalizeMarketingRow', () => {
  it('returns defaults when given null', () => {
    expect(normalizeMarketingRow(null)).toEqual(DEFAULT_MARKETING_SETTINGS)
  })

  it('trims text fields and converts blanks to null', () => {
    const row = normalizeMarketingRow({ id: 1, phone: '  01737 000000 ', street_address: '  ', price_range: '£' })
    expect(row.phone).toBe('01737 000000')
    expect(row.street_address).toBeNull()
    expect(row.price_range).toBe('£')
  })

  it('keeps null hours out of the settings entirely', () => {
    // Hours are never stored here; store_settings owns them.
    expect('business_hours' in DEFAULT_MARKETING_SETTINGS).toBe(false)
  })
})

describe('validateMarketingPatch', () => {
  it('accepts a known subset of keys', () => {
    const result = validateMarketingPatch({ phone: '01737 000000', price_range: '££' })
    expect(result.ok).toBe(true)
    if (result.ok) expect(Object.keys(result.patch).sort()).toEqual(['phone', 'price_range'])
  })

  it('rejects unknown keys', () => {
    const result = validateMarketingPatch({ id: 2 })
    expect(result).toEqual({ ok: false, error: expect.stringContaining('id') })
  })

  it('rejects a GA4 id that is not in G-XXXXXXXXXX form', () => {
    expect(validateMarketingPatch({ ga4_measurement_id: 'UA-12345' }).ok).toBe(false)
    expect(validateMarketingPatch({ ga4_measurement_id: 'G-ABC123XYZ' }).ok).toBe(true)
  })

  it('rejects a GTM id that is not in GTM-XXXXXX form', () => {
    expect(validateMarketingPatch({ gtm_container_id: 'GTM_BAD' }).ok).toBe(false)
    expect(validateMarketingPatch({ gtm_container_id: 'GTM-ABC123' }).ok).toBe(true)
  })

  it('rejects a non-numeric Meta pixel id', () => {
    expect(validateMarketingPatch({ meta_pixel_id: 'abc' }).ok).toBe(false)
    expect(validateMarketingPatch({ meta_pixel_id: '123456789012345' }).ok).toBe(true)
  })

  it('rejects malformed FAQ payloads', () => {
    expect(validateMarketingPatch({ faq: 'nope' }).ok).toBe(false)
    expect(validateMarketingPatch({ faq: [{ question: 'x' }] }).ok).toBe(false)
    expect(validateMarketingPatch({ faq: [{ question: 'x', answer: 'y' }] }).ok).toBe(true)
  })

  it('rejects malformed seo_overrides payloads', () => {
    expect(validateMarketingPatch({ seo_overrides: [] }).ok).toBe(false)
    expect(validateMarketingPatch({ seo_overrides: { '/deals': 'string' } }).ok).toBe(false)
    expect(validateMarketingPatch({ seo_overrides: { '/deals': { title: 'ok' } } }).ok).toBe(true)
  })

  it('rejects empty patches', () => {
    expect(validateMarketingPatch({}).ok).toBe(false)
  })
})
