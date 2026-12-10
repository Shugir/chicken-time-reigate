import { describe, expect, it } from 'vitest'
import {
  DEFAULT_MARKETING_SETTINGS,
  normalizeFaq,
  normalizeOverrides,
  normalizeMarketingRow,
  validateMarketingPatch,
  validateSocialUrl,
  normalizeWhatsAppNumber,
  syncSameAs,
  SOCIAL_PLATFORMS,
  TIKTOK_PIXEL_ID_PATTERN,
  GSC_TOKEN_PATTERN,
  EDITABLE_MARKETING_KEYS,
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

describe('new marketing fields: defaults and normalisation', () => {
  it('defaults WhatsApp off, floating button on, AI search on, AI training off, llms.txt on', () => {
    const d = DEFAULT_MARKETING_SETTINGS
    expect(d.whatsapp_enabled).toBe(false)
    expect(d.whatsapp_show_floating).toBe(true)
    expect(d.allow_ai_search_bots).toBe(true)
    expect(d.allow_ai_training_bots).toBe(false)
    expect(d.llms_txt_enabled).toBe(true)
    for (const k of ['facebook_url', 'instagram_url', 'tiktok_url', 'x_url', 'youtube_url', 'whatsapp_number',
      'whatsapp_message', 'tiktok_pixel_id', 'og_title', 'og_description', 'seo_home_title', 'seo_home_description',
      'seo_menu_title', 'seo_menu_description', 'seo_deals_title', 'seo_deals_description', 'business_summary',
      'service_areas'] as const) {
      expect(d[k], k).toBeNull()
    }
  })

  it('reads the new columns from a row, falling back to defaults for missing booleans', () => {
    const row = normalizeMarketingRow({
      facebook_url: ' https://www.facebook.com/chickentime ', whatsapp_enabled: true, whatsapp_number: '447700900123',
      whatsapp_show_floating: false, allow_ai_training_bots: true, og_title: '  ', tiktok_pixel_id: 'C4ABCDEFGHIJKLMNOPQR',
    })
    expect(row.facebook_url).toBe('https://www.facebook.com/chickentime')
    expect(row.whatsapp_enabled).toBe(true)
    expect(row.whatsapp_show_floating).toBe(false)
    expect(row.allow_ai_training_bots).toBe(true)
    expect(row.allow_ai_search_bots).toBe(true)
    expect(row.llms_txt_enabled).toBe(true)
    expect(row.og_title).toBeNull()
    expect(row.tiktok_pixel_id).toBe('C4ABCDEFGHIJKLMNOPQR')
  })

  it('treats a non-boolean stored value as the default, never truthy', () => {
    const row = normalizeMarketingRow({ whatsapp_enabled: 'yes', allow_ai_training_bots: 1 })
    expect(row.whatsapp_enabled).toBe(false)
    expect(row.allow_ai_training_bots).toBe(false)
  })

  it('makes every new column editable', () => {
    for (const k of ['facebook_url', 'whatsapp_enabled', 'tiktok_pixel_id', 'seo_deals_description', 'llms_txt_enabled']) {
      expect(EDITABLE_MARKETING_KEYS.has(k), k).toBe(true)
    }
  })
})

describe('validateSocialUrl', () => {
  it('accepts https URLs on the platform host or its subdomains', () => {
    expect(validateSocialUrl('facebook', 'https://www.facebook.com/chickentime')).toBe('https://www.facebook.com/chickentime')
    expect(validateSocialUrl('facebook', 'https://fb.com/chickentime')).toBe('https://fb.com/chickentime')
    expect(validateSocialUrl('facebook', 'https://m.facebook.com/chickentime')).toBe('https://m.facebook.com/chickentime')
    expect(validateSocialUrl('instagram', 'https://instagram.com/chickentime')).toBe('https://instagram.com/chickentime')
    expect(validateSocialUrl('tiktok', 'https://www.tiktok.com/@chickentime')).toBe('https://www.tiktok.com/@chickentime')
    expect(validateSocialUrl('x', 'https://x.com/chickentime')).toBe('https://x.com/chickentime')
    expect(validateSocialUrl('x', 'https://twitter.com/chickentime')).toBe('https://twitter.com/chickentime')
    expect(validateSocialUrl('youtube', 'https://www.youtube.com/@chickentime')).toBe('https://www.youtube.com/@chickentime')
    expect(validateSocialUrl('youtube', 'https://youtu.be/abc123')).toBe('https://youtu.be/abc123')
  })

  it('trims surrounding whitespace and is case-insensitive on the host', () => {
    expect(validateSocialUrl('instagram', '  https://WWW.Instagram.com/chickentime  ')).toBe('https://www.instagram.com/chickentime')
  })

  it('rejects non-https schemes and script injection', () => {
    expect(validateSocialUrl('facebook', 'http://facebook.com/chickentime')).toBeNull()
    expect(validateSocialUrl('facebook', 'javascript:alert(1)//facebook.com')).toBeNull()
    expect(validateSocialUrl('facebook', 'JavaScript://facebook.com/%0aalert(1)')).toBeNull()
    expect(validateSocialUrl('facebook', 'data:text/html,facebook.com')).toBeNull()
    expect(validateSocialUrl('facebook', '//facebook.com/chickentime')).toBeNull()
    expect(validateSocialUrl('facebook', 'facebook.com/chickentime')).toBeNull()
  })

  it('rejects look-alike hosts and the platform name hidden in the path, query or credentials', () => {
    expect(validateSocialUrl('facebook', 'https://evil.com/facebook.com')).toBeNull()
    expect(validateSocialUrl('facebook', 'https://evil.com/?u=https://facebook.com')).toBeNull()
    expect(validateSocialUrl('facebook', 'https://facebook.com.evil.com/x')).toBeNull()
    expect(validateSocialUrl('facebook', 'https://evilfacebook.com/x')).toBeNull()
    expect(validateSocialUrl('facebook', 'https://facebook.com@evil.com/x')).toBeNull()
    expect(validateSocialUrl('facebook', 'https://user:pass@facebook.com/x')).toBeNull()
    expect(validateSocialUrl('instagram', 'https://facebook.com/chickentime')).toBeNull()
  })

  it('rejects quotes, angle brackets and whitespace that could break out of an attribute', () => {
    expect(validateSocialUrl('facebook', 'https://facebook.com/x"><script>alert(1)</script>')).toBeNull()
    expect(validateSocialUrl('facebook', 'https://facebook.com/a b')).toBeNull()
  })

  it('rejects over-long URLs, explicit ports, blanks and non-strings', () => {
    expect(validateSocialUrl('facebook', `https://facebook.com/${'a'.repeat(300)}`)).toBeNull()
    expect(validateSocialUrl('facebook', 'https://facebook.com:8443/x')).toBeNull()
    expect(validateSocialUrl('facebook', '')).toBeNull()
    expect(validateSocialUrl('facebook', null)).toBeNull()
    expect(validateSocialUrl('facebook', 42)).toBeNull()
  })

  it('lists exactly the five platforms with their columns', () => {
    expect(Object.keys(SOCIAL_PLATFORMS)).toEqual(['facebook', 'instagram', 'tiktok', 'x', 'youtube'])
    expect(SOCIAL_PLATFORMS.x.column).toBe('x_url')
    expect(SOCIAL_PLATFORMS.facebook.hosts).toEqual(['facebook.com', 'fb.com'])
  })
})

describe('normalizeWhatsAppNumber', () => {
  it('turns a UK mobile in national form into international digits', () => {
    expect(normalizeWhatsAppNumber('07700 900123')).toBe('447700900123')
    expect(normalizeWhatsAppNumber('07700-900-123')).toBe('447700900123')
  })

  it('accepts +44, 0044 and the +44 (0) form', () => {
    expect(normalizeWhatsAppNumber('+44 7700 900123')).toBe('447700900123')
    expect(normalizeWhatsAppNumber('0044 7700 900123')).toBe('447700900123')
    expect(normalizeWhatsAppNumber('+44 (0)7700 900123')).toBe('447700900123')
    expect(normalizeWhatsAppNumber('447700900123')).toBe('447700900123')
  })

  it('keeps other countries in international form', () => {
    expect(normalizeWhatsAppNumber('+1 415 555 2671')).toBe('14155552671')
  })

  it('rejects letters, too short, too long, blanks and non-strings', () => {
    expect(normalizeWhatsAppNumber('07700 90012a')).toBeNull()
    expect(normalizeWhatsAppNumber('12345')).toBeNull()
    expect(normalizeWhatsAppNumber('1234567890123456')).toBeNull()
    expect(normalizeWhatsAppNumber('')).toBeNull()
    expect(normalizeWhatsAppNumber('+')).toBeNull()
    expect(normalizeWhatsAppNumber(null)).toBeNull()
    expect(normalizeWhatsAppNumber(447700900123)).toBeNull()
    expect(normalizeWhatsAppNumber('447700900123?text=hi')).toBeNull()
  })
})

describe('tracking and verification patterns', () => {
  it('TikTok pixel: 16 to 24 uppercase letters or digits', () => {
    expect(TIKTOK_PIXEL_ID_PATTERN.test('C4ABCDEFGHIJKLMNOPQR')).toBe(true)
    expect(TIKTOK_PIXEL_ID_PATTERN.test('c4abcdefghijklmnopqr')).toBe(false)
    expect(TIKTOK_PIXEL_ID_PATTERN.test('SHORT123')).toBe(false)
    expect(TIKTOK_PIXEL_ID_PATTERN.test('C4ABCDEFGH"><script>')).toBe(false)
  })

  it('Google verification token: 10 to 100 of A-Z a-z 0-9 _ -', () => {
    expect(GSC_TOKEN_PATTERN.test('abcDEF123_-xyz')).toBe(true)
    expect(GSC_TOKEN_PATTERN.test('short')).toBe(false)
    expect(GSC_TOKEN_PATTERN.test('<meta name="google-site-verification" content="abcDEF123_-xyz">')).toBe(false)
    expect(GSC_TOKEN_PATTERN.test('abc def 123 456')).toBe(false)
  })
})

describe('validateMarketingPatch: new fields', () => {
  const ok = (body: Record<string, unknown>) => {
    const r = validateMarketingPatch(body)
    if (!r.ok) throw new Error(r.error)
    return r.patch
  }
  const err = (body: Record<string, unknown>) => {
    const r = validateMarketingPatch(body)
    expect(r.ok).toBe(false)
    return r.ok ? '' : r.error
  }

  it('turns blank strings into null for every nullable text field', () => {
    expect(ok({ facebook_url: '', og_title: '   ', whatsapp_number: '', tiktok_pixel_id: '', gsc_verification: '',
      ga4_measurement_id: '', phone: ' ', default_og_image_url: '' }))
      .toEqual({ facebook_url: null, og_title: null, whatsapp_number: null, tiktok_pixel_id: null,
        gsc_verification: null, ga4_measurement_id: null, phone: null, default_og_image_url: null })
  })

  it('accepts null for nullable text fields and rejects non-string values', () => {
    expect(ok({ x_url: null })).toEqual({ x_url: null })
    expect(err({ og_title: 42 })).toBe('Share title must be text')
    expect(err({ postal_code: 42 })).toBe('Postal code must be text')
    expect(err({ facebook_url: 42 })).toBe('Facebook link must be text')
  })

  it('stores a valid social URL in its normalised form and names the platform on failure', () => {
    expect(ok({ facebook_url: ' https://www.facebook.com/chickentime ' })).toEqual({ facebook_url: 'https://www.facebook.com/chickentime' })
    expect(err({ facebook_url: 'https://evil.com/facebook.com' })).toMatch(/Facebook/)
    expect(err({ instagram_url: 'javascript:alert(1)' })).toMatch(/Instagram/)
    expect(err({ x_url: 'http://x.com/chickentime' })).toMatch(/https/)
  })

  it('normalises the WhatsApp number to digits and rejects junk', () => {
    expect(ok({ whatsapp_number: '07700 900123' })).toEqual({ whatsapp_number: '447700900123' })
    expect(err({ whatsapp_number: 'call me' })).toMatch(/WhatsApp/)
  })

  it('validates the TikTok pixel and Google verification token', () => {
    expect(ok({ tiktok_pixel_id: ' C4ABCDEFGHIJKLMNOPQR ' })).toEqual({ tiktok_pixel_id: 'C4ABCDEFGHIJKLMNOPQR' })
    expect(err({ tiktok_pixel_id: 'c4abcdefghijklmnopqr' })).toMatch(/TikTok/)
    expect(ok({ gsc_verification: 'abcDEF123_-xyz' })).toEqual({ gsc_verification: 'abcDEF123_-xyz' })
    expect(err({ gsc_verification: '<meta name="google-site-verification" content="abcDEF123_-xyz">' })).toMatch(/verification/i)
  })

  it('rejects tracking IDs carrying an injection payload', () => {
    expect(err({ ga4_measurement_id: 'G-123"><script>' })).toMatch(/GA4/)
    expect(err({ gtm_container_id: "GTM-ABCD');alert(1)//" })).toMatch(/GTM/)
    expect(err({ meta_pixel_id: '12345<script>' })).toMatch(/pixel/i)
  })

  it('enforces text length limits with the limit in the message', () => {
    const cases: [string, number][] = [
      ['og_title', 90], ['og_description', 200], ['whatsapp_message', 500],
      ['seo_home_title', 70], ['seo_menu_title', 70], ['seo_deals_title', 70],
      ['seo_home_description', 170], ['seo_menu_description', 170], ['seo_deals_description', 170],
      ['business_summary', 1000], ['service_areas', 500],
    ]
    for (const [key, max] of cases) {
      expect(ok({ [key]: 'a'.repeat(max) }), key).toEqual({ [key]: 'a'.repeat(max) })
      expect(err({ [key]: 'a'.repeat(max + 1) }), key).toContain(String(max))
    }
  })

  it('requires real booleans for the switches', () => {
    expect(ok({ whatsapp_enabled: true, allow_ai_training_bots: false })).toEqual({ whatsapp_enabled: true, allow_ai_training_bots: false })
    for (const key of ['whatsapp_enabled', 'whatsapp_show_floating', 'allow_ai_search_bots', 'allow_ai_training_bots', 'llms_txt_enabled']) {
      expect(validateMarketingPatch({ [key]: 'true' }).ok, key).toBe(false)
      expect(validateMarketingPatch({ [key]: null }).ok, key).toBe(false)
      expect(validateMarketingPatch({ [key]: 1 }).ok, key).toBe(false)
    }
    expect(err({ whatsapp_enabled: 'yes' })).toBe('WhatsApp chat must be on or off')
  })

  it('accepts an https or site-relative OG image and rejects anything else', () => {
    expect(ok({ default_og_image_url: 'https://cdn.example.com/og.jpg' })).toEqual({ default_og_image_url: 'https://cdn.example.com/og.jpg' })
    expect(ok({ default_og_image_url: '/images/og.jpg' })).toEqual({ default_og_image_url: '/images/og.jpg' })
    expect(err({ default_og_image_url: 'http://cdn.example.com/og.jpg' })).toMatch(/image/i)
    expect(err({ default_og_image_url: '//evil.com/og.jpg' })).toMatch(/image/i)
    expect(err({ default_og_image_url: 'javascript:alert(1)' })).toMatch(/image/i)
    expect(err({ default_og_image_url: 'og.jpg' })).toMatch(/image/i)
  })

  it('requires same_as to be a list of strings', () => {
    expect(err({ same_as: 'https://facebook.com/x' })).toMatch(/same_as|profile/i)
    expect(err({ same_as: [1, 2] })).toMatch(/same_as|profile/i)
  })
})

describe('syncSameAs', () => {
  const current = {
    ...DEFAULT_MARKETING_SETTINGS,
    facebook_url: 'https://facebook.com/old',
    same_as: ['https://facebook.com/old', 'https://www.tripadvisor.co.uk/ct', 'https://instagram.com/stale'],
  }

  it('leaves a patch without social fields or same_as untouched', () => {
    expect(syncSameAs({ phone: '01737' }, current)).toEqual({ phone: '01737' })
  })

  it('rebuilds same_as from the social columns, keeping non-social profiles', () => {
    const out = syncSameAs({ instagram_url: 'https://instagram.com/new' }, current)
    expect(out.same_as).toEqual([
      'https://facebook.com/old',
      'https://instagram.com/new',
      'https://www.tripadvisor.co.uk/ct',
    ])
    expect(out.instagram_url).toBe('https://instagram.com/new')
  })

  it('removes a platform from same_as when its column is cleared', () => {
    const out = syncSameAs({ facebook_url: null }, current)
    expect(out.same_as).toEqual(['https://www.tripadvisor.co.uk/ct'])
  })

  it('derives the social columns from same_as when only same_as is patched', () => {
    const out = syncSameAs({ same_as: ['https://x.com/ct', 'https://www.youtube.com/@ct', 'https://yelp.com/ct', 'https://twitter.com/second'] }, current)
    expect(out).toEqual({
      same_as: ['https://x.com/ct', 'https://www.youtube.com/@ct', 'https://yelp.com/ct', 'https://twitter.com/second'],
      facebook_url: null,
      instagram_url: null,
      tiktok_url: null,
      x_url: 'https://x.com/ct',
      youtube_url: 'https://www.youtube.com/@ct',
    })
  })

  it('never derives a column from a look-alike entry', () => {
    const out = syncSameAs({ same_as: ['https://evil.com/facebook.com', 'http://facebook.com/ct'] }, current)
    expect(out.facebook_url).toBeNull()
  })

  it('social fields win when both are patched, and same_as has no duplicates', () => {
    const out = syncSameAs({
      facebook_url: 'https://facebook.com/new',
      same_as: ['https://facebook.com/other', 'https://yelp.com/ct', 'https://yelp.com/ct'],
    }, current)
    expect(out.same_as).toEqual(['https://facebook.com/new', 'https://yelp.com/ct'])
  })
})
