import { describe, it, expect } from 'vitest'
import { DEFAULT_MARKETING_SETTINGS, type MarketingSettings } from '@/lib/marketing-settings'
import { toPublicMarketing, EMPTY_PUBLIC_MARKETING } from './public'

const settings = (over: Partial<MarketingSettings> = {}): MarketingSettings => ({ ...DEFAULT_MARKETING_SETTINGS, ...over })

describe('toPublicMarketing', () => {
  it('returns the empty shape for blank settings', () => {
    expect(toPublicMarketing(settings())).toEqual(EMPTY_PUBLIC_MARKETING)
  })

  it('keeps valid socials in platform order and drops invalid ones', () => {
    const out = toPublicMarketing(settings({
      youtube_url:   'https://www.youtube.com/@chickentime',
      instagram_url: 'https://instagram.com/chickentime',
      facebook_url:  'http://facebook.com/chickentime',        // not https
      tiktok_url:    'https://evil.example/tiktok.com',          // wrong host
      x_url:         'javascript:alert(1)',
    }))
    expect(out.socials).toEqual([
      { platform: 'instagram', label: 'Instagram', url: 'https://instagram.com/chickentime' },
      { platform: 'youtube',   label: 'YouTube',   url: 'https://www.youtube.com/@chickentime' },
    ])
  })

  it('whatsapp is null unless enabled with a valid number', () => {
    expect(toPublicMarketing(settings({ whatsapp_enabled: false, whatsapp_number: '447700900123' })).whatsapp).toBeNull()
    expect(toPublicMarketing(settings({ whatsapp_enabled: true, whatsapp_number: null })).whatsapp).toBeNull()
    expect(toPublicMarketing(settings({ whatsapp_enabled: true, whatsapp_number: '12' })).whatsapp).toBeNull()
  })

  it('builds the official wa.me link with the encoded message and floating flag', () => {
    const out = toPublicMarketing(settings({
      whatsapp_enabled: true, whatsapp_number: '447700900123',
      whatsapp_message: 'Hi & hello', whatsapp_show_floating: false,
    }))
    expect(out.whatsapp).toEqual({ link: 'https://wa.me/447700900123?text=Hi%20%26%20hello', showFloating: false })
  })

  it('sanitizes tracking ids, nulling malformed ones', () => {
    const ok = toPublicMarketing(settings({
      ga4_measurement_id: 'G-ABC1234', gtm_container_id: 'GTM-ABCD12',
      meta_pixel_id: '1234567890', tiktok_pixel_id: 'C4ABCDEFGHIJKLMNOPQR',
    }))
    expect(ok.tracking).toEqual({ ga4: 'G-ABC1234', gtm: 'GTM-ABCD12', metaPixel: '1234567890', tiktokPixel: 'C4ABCDEFGHIJKLMNOPQR' })

    const bad = toPublicMarketing(settings({
      ga4_measurement_id: "G-1');alert(1)//", gtm_container_id: 'GTM-<x>',
      meta_pixel_id: '12ab', tiktok_pixel_id: 'lowercase-not-allowed',
    }))
    expect(bad.tracking).toEqual({ ga4: null, gtm: null, metaPixel: null, tiktokPixel: null })
  })

  it('never leaks other settings fields', () => {
    const out = toPublicMarketing(settings({
      legal_name: 'Secret Ltd', email: 'owner@x.test', gsc_verification: 'abcdefghij12',
      whatsapp_enabled: true, whatsapp_number: '447700900123',
    }))
    expect(Object.keys(out).sort()).toEqual(['socials', 'tracking', 'whatsapp'])
    expect(JSON.stringify(out)).not.toMatch(/Secret Ltd|owner@x\.test|abcdefghij12/)
  })
})
