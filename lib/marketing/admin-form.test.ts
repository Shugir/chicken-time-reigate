import { describe, it, expect } from 'vitest'
import { DEFAULT_MARKETING_SETTINGS, type MarketingSettings } from '@/lib/marketing-settings'
import {
  buildMarketingPatch,
  draftFromSettings,
  extractGscToken,
  formatWhatsAppPreview,
  sharePreview,
  validateDraft,
  SITE_DEFAULT_TITLE,
  SITE_DEFAULT_DESCRIPTION,
} from './admin-form'

const saved: MarketingSettings = {
  ...DEFAULT_MARKETING_SETTINGS,
  facebook_url: 'https://www.facebook.com/chickentime',
  whatsapp_number: '447123456789',
  gsc_verification: 'abcDEF123_-xyz',
}

describe('extractGscToken', () => {
  it('returns a bare token trimmed', () => {
    expect(extractGscToken('  abcDEF123_-xyz ')).toBe('abcDEF123_-xyz')
  })
  it('extracts content from a pasted meta tag', () => {
    expect(extractGscToken('<meta name="google-site-verification" content="abcDEF123_-xyz" />')).toBe('abcDEF123_-xyz')
    expect(extractGscToken("<meta content='tok_1234567890' name='google-site-verification'>")).toBe('tok_1234567890')
  })
  it('leaves a tag without content untouched so validation rejects it', () => {
    expect(extractGscToken('<meta name="google-site-verification">')).toBe('<meta name="google-site-verification">')
  })
})

describe('buildMarketingPatch', () => {
  it('is empty for an untouched draft', () => {
    expect(buildMarketingPatch(saved, draftFromSettings(saved))).toEqual({})
  })
  it('ignores edits that store the same value', () => {
    const draft = {
      ...draftFromSettings(saved),
      whatsapp_number: '07123 456789',
      gsc_verification: '<meta name="google-site-verification" content="abcDEF123_-xyz">',
      facebook_url: ' https://www.facebook.com/chickentime ',
    }
    expect(buildMarketingPatch(saved, draft)).toEqual({})
  })
  it('sends only changed keys, blank text as null', () => {
    const draft = { ...draftFromSettings(saved), facebook_url: '', og_title: 'Hot wings', whatsapp_enabled: true }
    expect(buildMarketingPatch(saved, draft)).toEqual({ facebook_url: null, og_title: 'Hot wings', whatsapp_enabled: true })
  })
  describe('legacy saved values do not open the form dirty', () => {
    const legacy = (overrides: Partial<MarketingSettings>): MarketingSettings => ({ ...DEFAULT_MARKETING_SETTINGS, ...overrides })

    it('bare-host social URL (no trailing slash)', () => {
      const s = legacy({ facebook_url: 'https://facebook.com' })
      expect(buildMarketingPatch(s, draftFromSettings(s))).toEqual({})
    })
    it('uppercase social host', () => {
      const s = legacy({ instagram_url: 'https://WWW.Instagram.COM/chickentime' })
      expect(buildMarketingPatch(s, draftFromSettings(s))).toEqual({})
    })
    it('whole <meta> tag stored in gsc_verification', () => {
      const s = legacy({ gsc_verification: '<meta name="google-site-verification" content="abcDEF123_-xyz" />' })
      expect(buildMarketingPatch(s, draftFromSettings(s))).toEqual({})
    })
    it('still sends a real change to a legacy field', () => {
      const s = legacy({ facebook_url: 'https://facebook.com' })
      const draft = { ...draftFromSettings(s), facebook_url: 'https://facebook.com/newpage' }
      expect(buildMarketingPatch(s, draft)).toEqual({ facebook_url: 'https://facebook.com/newpage' })
    })
  })
  it('sends the extracted token for a changed pasted meta tag', () => {
    const draft = { ...draftFromSettings(saved), gsc_verification: '<meta name="google-site-verification" content="newToken_12345">' }
    expect(buildMarketingPatch(saved, draft)).toEqual({ gsc_verification: 'newToken_12345' })
  })
})

describe('validateDraft', () => {
  it('passes the defaults', () => {
    expect(validateDraft(draftFromSettings(DEFAULT_MARKETING_SETTINGS))).toEqual({})
  })
  it('flags invalid fields with the API messages', () => {
    const errors = validateDraft({
      ...draftFromSettings(DEFAULT_MARKETING_SETTINGS),
      instagram_url: 'https://evil.example/instagram.com',
      ga4_measurement_id: 'UA-123',
      tiktok_pixel_id: 'short',
      gsc_verification: '<meta content="bad token!">',
      whatsapp_number: '123',
    })
    expect(Object.keys(errors).sort()).toEqual(['ga4_measurement_id', 'gsc_verification', 'instagram_url', 'tiktok_pixel_id', 'whatsapp_number'])
    expect(errors.ga4_measurement_id).toMatch(/G-XXXXXXXXXX/)
  })
  it('accepts a valid pasted meta tag', () => {
    const errors = validateDraft({
      ...draftFromSettings(DEFAULT_MARKETING_SETTINGS),
      gsc_verification: '<meta name="google-site-verification" content="abcDEF123_-xyz" />',
    })
    expect(errors).toEqual({})
  })
  it('requires a number when WhatsApp chat is on', () => {
    const errors = validateDraft({ ...draftFromSettings(DEFAULT_MARKETING_SETTINGS), whatsapp_enabled: true })
    expect(errors.whatsapp_number).toMatch(/number/)
  })
})

describe('formatWhatsAppPreview', () => {
  it('formats UK mobiles', () => {
    expect(formatWhatsAppPreview('07123 456789')).toBe('+44 7123 456789')
    expect(formatWhatsAppPreview('+44 (0)7123-456789')).toBe('+44 7123 456789')
  })
  it('falls back to +digits and null for invalid', () => {
    expect(formatWhatsAppPreview('+1 415 555 0100')).toBe('+14155550100')
    expect(formatWhatsAppPreview('12')).toBeNull()
  })
})

describe('sharePreview', () => {
  it('uses site defaults for blanks', () => {
    expect(sharePreview({ og_title: '', og_description: ' ', default_og_image_url: '' })).toEqual({
      title: SITE_DEFAULT_TITLE, description: SITE_DEFAULT_DESCRIPTION, image: null,
    })
  })
  it('truncates long text with an ellipsis and drops unsafe images', () => {
    const p = sharePreview({ og_title: 'word '.repeat(30), og_description: 'x', default_og_image_url: 'javascript:alert(1)' })
    expect(p.title.endsWith('…')).toBe(true)
    expect(p.title.length).toBeLessThanOrEqual(66)
    expect(p.image).toBeNull()
  })
  it('keeps https and site-path images', () => {
    expect(sharePreview({ og_title: '', og_description: '', default_og_image_url: '/og.png' }).image).toBe('/og.png')
    expect(sharePreview({ og_title: '', og_description: '', default_og_image_url: 'https://cdn.example.com/a.jpg' }).image).toBe('https://cdn.example.com/a.jpg')
  })
})
