import { describe, it, expect } from 'vitest'
import { DEFAULT_MARKETING_SETTINGS, type MarketingSettings } from '@/lib/marketing-settings'
import { buildRootMetadata, ROOT_TITLE, ROOT_DESCRIPTION } from './root-metadata'

const settings = (over: Partial<MarketingSettings> = {}): MarketingSettings => ({ ...DEFAULT_MARKETING_SETTINGS, ...over })
const SITE = 'https://newchickentime.com'

describe('buildRootMetadata', () => {
  it('blank settings produce exactly the old static metadata', () => {
    expect(buildRootMetadata(settings(), SITE)).toEqual({
      title: 'Chicken Time Reigate',
      description: 'Fresh, crispy chicken delivered fast in Reigate. Order burgers, wings, sides and drinks.',
    })
    expect(ROOT_TITLE).toBe('Chicken Time Reigate')
    expect(ROOT_DESCRIPTION).toBe('Fresh, crispy chicken delivered fast in Reigate. Order burgers, wings, sides and drinks.')
  })

  it('whitespace-only fields count as blank', () => {
    expect(buildRootMetadata(settings({ og_title: '  ', og_description: '', default_og_image_url: ' ', gsc_verification: '' }), SITE))
      .toEqual({ title: ROOT_TITLE, description: ROOT_DESCRIPTION })
  })

  it('adds openGraph/twitter defaults with an absolute image and the verification token', () => {
    const meta = buildRootMetadata(settings({
      og_title: 'Crispy Reigate', og_description: 'Best wings in town',
      default_og_image_url: '/og/share.jpg', gsc_verification: 'abc_DEF-123456',
    }), SITE)
    expect(meta.title).toBe(ROOT_TITLE)
    expect(meta.description).toBe(ROOT_DESCRIPTION)
    expect(meta.openGraph).toEqual({
      title: 'Crispy Reigate', description: 'Best wings in town', siteName: ROOT_TITLE,
      type: 'website', locale: 'en_GB',
      images: [{ url: 'https://newchickentime.com/og/share.jpg', alt: 'Crispy Reigate' }],
    })
    expect(meta.twitter).toEqual({
      card: 'summary_large_image', title: 'Crispy Reigate', description: 'Best wings in town',
      images: ['https://newchickentime.com/og/share.jpg'],
    })
    expect(meta.verification).toEqual({ google: 'abc_DEF-123456' })
  })

  it('falls back to the root title/description for a missing og field', () => {
    const meta = buildRootMetadata(settings({ og_title: 'Only title' }), SITE)
    expect(meta.openGraph).toMatchObject({ title: 'Only title', description: ROOT_DESCRIPTION })
    expect(meta.openGraph).not.toHaveProperty('images')
    expect(meta.twitter).toMatchObject({ card: 'summary', title: 'Only title' })
  })

  it('drops a malicious or malformed verification value', () => {
    for (const bad of ['"><script>alert(1)</script>', '<meta name="google-site-verification" content="abcdefghijk">', 'short', 'a b c d e f g h']) {
      expect(buildRootMetadata(settings({ gsc_verification: bad }), SITE)).not.toHaveProperty('verification')
    }
  })
})
