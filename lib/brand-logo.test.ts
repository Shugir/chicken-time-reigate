import { describe, it, expect } from 'vitest'
import {
  brandIconHref, brandIcons, brandLogo, brandLogoVersion, customBrandLogo,
  DEFAULT_BRAND_LOGO, DEFAULT_BRAND_WORDMARK, isFetchableLogoUrl,
} from './brand-logo'

const SAVED = 'https://abc.supabase.co/storage/v1/object/public/brand/logos/logo?t=1765800000000'

describe('brandLogo', () => {
  it('returns the saved logo when one is set', () => {
    expect(brandLogo(SAVED)).toBe(SAVED)
    expect(brandLogo(SAVED, DEFAULT_BRAND_WORDMARK)).toBe(SAVED)
  })

  it('falls back to the default only when the logo is empty', () => {
    for (const empty of [null, undefined, '', '   ']) {
      expect(brandLogo(empty)).toBe(DEFAULT_BRAND_LOGO)
      expect(brandLogo(empty, DEFAULT_BRAND_WORDMARK)).toBe(DEFAULT_BRAND_WORDMARK)
      expect(customBrandLogo(empty)).toBeNull()
    }
  })
})

describe('brandLogoVersion / brandIcons', () => {
  it('is "default" with no logo and a stable fingerprint otherwise', () => {
    expect(brandLogoVersion(null)).toBe('default')
    expect(brandLogoVersion(SAVED)).toBe(brandLogoVersion(SAVED))
    expect(brandLogoVersion(SAVED)).toMatch(/^[0-9a-z]+$/)
  })

  it('changes when the logo is re-uploaded, busting the favicon cache', () => {
    const reupload = SAVED.replace('1765800000000', '1765800099999')
    expect(brandLogoVersion(reupload)).not.toBe(brandLogoVersion(SAVED))
    expect(brandIconHref(reupload)).not.toBe(brandIconHref(SAVED))
  })

  it('points icon, shortcut and apple at the versioned endpoint', () => {
    const href = `/api/brand-icon?v=${brandLogoVersion(SAVED)}`
    expect(brandIcons(SAVED)).toEqual({ icon: href, shortcut: href, apple: href })
    expect(brandIcons(null).icon).toBe('/api/brand-icon?v=default')
  })
})

describe('isFetchableLogoUrl', () => {
  const SUPABASE = 'https://abc.supabase.co'

  it('allows only public storage on the project origin', () => {
    expect(isFetchableLogoUrl(SAVED, SUPABASE)).toBe(true)
    expect(isFetchableLogoUrl('http://127.0.0.1:54321/storage/v1/object/public/brand/logos/logo', 'http://127.0.0.1:54321')).toBe(true)
  })

  it.each([
    'https://evil.example/storage/v1/object/public/x.png',
    'http://abc.supabase.co/storage/v1/object/public/brand/logo',
    'https://abc.supabase.co/rest/v1/store_settings',
    'https://user:pw@abc.supabase.co/storage/v1/object/public/brand/logo',
    'http://169.254.169.254/latest/meta-data',
    '/chicken-time-logo_v1.png',
    'not a url',
  ])('refuses %s', (url) => {
    expect(isFetchableLogoUrl(url, SUPABASE)).toBe(false)
  })

  it('refuses everything without a configured Supabase URL', () => {
    expect(isFetchableLogoUrl(SAVED, undefined)).toBe(false)
  })
})
