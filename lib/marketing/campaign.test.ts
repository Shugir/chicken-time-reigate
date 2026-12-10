import { describe, it, expect } from 'vitest'
import {
  buildWhatsAppLink,
  CAMPAIGN_PLATFORMS,
  CAMPAIGN_DESTINATIONS,
  dealPath,
  slugCampaign,
  buildCampaignUrl,
  starterCaption,
  qrSvg,
  qrPngDataUrl,
} from './campaign'

describe('buildWhatsAppLink', () => {
  it('builds a bare wa.me link from a UK national number', () => {
    expect(buildWhatsAppLink('07700 900123')).toBe('https://wa.me/447700900123')
  })

  it('omits text when message is blank', () => {
    expect(buildWhatsAppLink('+44 7700 900123', '   ')).toBe('https://wa.me/447700900123')
  })

  it('encodes &, ? and emoji in the message', () => {
    const link = buildWhatsAppLink('447700900123', 'Hi & hello? 🍗')
    expect(link).toBe(`https://wa.me/447700900123?text=${encodeURIComponent('Hi & hello? 🍗')}`)
    expect(link).toContain('%26')
    expect(link).toContain('%3F')
    expect(link).not.toContain('🍗')
  })

  it('returns null for an invalid number', () => {
    expect(buildWhatsAppLink('abc')).toBeNull()
    expect(buildWhatsAppLink('123')).toBeNull()
    expect(buildWhatsAppLink(null)).toBeNull()
  })
})

describe('constants', () => {
  it('lists the six platforms', () => {
    expect(CAMPAIGN_PLATFORMS).toEqual(['facebook', 'instagram', 'tiktok', 'x', 'youtube', 'whatsapp'])
  })

  it('lists home, deals and order destinations', () => {
    expect(CAMPAIGN_DESTINATIONS.map((d) => d.path)).toEqual(['/', '/deals', '/order'])
    expect(CAMPAIGN_DESTINATIONS.map((d) => d.caption)).toEqual(['our website', 'our deals', 'our menu'])
  })

  it('dealPath builds /deals/<id> for safe ids only', () => {
    expect(dealPath('summer-box_2')).toBe('/deals/summer-box_2')
    expect(dealPath('../admin')).toBeNull()
    expect(dealPath('a/b')).toBeNull()
    expect(dealPath('')).toBeNull()
    expect(dealPath('a?b=1')).toBeNull()
  })
})

describe('slugCampaign', () => {
  it('lowercases and hyphenates', () => {
    expect(slugCampaign('Summer Wings Deal!')).toBe('summer-wings-deal')
  })

  it('collapses and trims separators', () => {
    expect(slugCampaign('  --Big   ### Box--  ')).toBe('big-box')
  })

  it('falls back to promo for blank or symbol-only input', () => {
    expect(slugCampaign('')).toBe('promo')
    expect(slugCampaign('   ')).toBe('promo')
    expect(slugCampaign('🍗🍗')).toBe('promo')
  })

  it('caps at 60 chars without a trailing hyphen', () => {
    const slug = slugCampaign(`${'a'.repeat(59)} bbbb`)
    expect(slug.length).toBeLessThanOrEqual(60)
    expect(slug.endsWith('-')).toBe(false)
    expect(slug).toBe('a'.repeat(59))
  })

  it('strips accents rather than dropping letters', () => {
    expect(slugCampaign('Café Crème')).toBe('cafe-creme')
  })
})

describe('buildCampaignUrl', () => {
  it('builds a social UTM url with the default site', () => {
    expect(buildCampaignUrl({ path: '/deals', platform: 'instagram', campaign: 'Summer Wings' })).toBe(
      'https://newchickentime.com/deals?utm_source=instagram&utm_medium=social&utm_campaign=summer-wings',
    )
  })

  it('uses messaging medium for whatsapp', () => {
    expect(buildCampaignUrl({ path: '/', platform: 'whatsapp', campaign: 'x' })).toContain('utm_medium=messaging')
  })

  it('honours a custom siteUrl without doubling slashes', () => {
    expect(buildCampaignUrl({ siteUrl: 'http://localhost:3000/', path: '/order', platform: 'x', campaign: 'Launch' })).toBe(
      'http://localhost:3000/order?utm_source=x&utm_medium=social&utm_campaign=launch',
    )
  })

  it('accepts a deal path', () => {
    expect(buildCampaignUrl({ path: '/deals/box_1', platform: 'tiktok', campaign: '' })).toBe(
      'https://newchickentime.com/deals/box_1?utm_source=tiktok&utm_medium=social&utm_campaign=promo',
    )
  })

  it('rejects unknown platforms', () => {
    expect(() => buildCampaignUrl({ path: '/', platform: 'myspace' as never, campaign: 'a' })).toThrow()
  })

  it('rejects path injection', () => {
    for (const path of ['deals', '//evil.com', 'https://evil.com', '/deals?x=1', '/deals#x', '/a b', '/deals/../admin', '/deals/a/b', '/\\evil.com']) {
      expect(() => buildCampaignUrl({ path, platform: 'facebook', campaign: 'a' }), path).toThrow()
    }
  })
})

describe('starterCaption', () => {
  const url = 'https://newchickentime.com/deals?utm_source=x'

  it('ends with the url on every platform', () => {
    for (const platform of CAMPAIGN_PLATFORMS) {
      expect(starterCaption({ platform, destinationLabel: 'our deals', url }).endsWith(url)).toBe(true)
    }
  })

  it('adds hashtags for instagram and tiktok', () => {
    expect(starterCaption({ platform: 'instagram', destinationLabel: 'our deals', url })).toMatch(/#\w+/)
    expect(starterCaption({ platform: 'tiktok', destinationLabel: 'our deals', url })).toMatch(/#\w+/)
  })

  it('has no hashtags for whatsapp', () => {
    expect(starterCaption({ platform: 'whatsapp', destinationLabel: 'our deals', url })).not.toContain('#')
  })

  it('mentions the destination', () => {
    expect(starterCaption({ platform: 'facebook', destinationLabel: 'our menu', url })).toContain('our menu')
  })

  it('reads naturally with each destination caption phrase', () => {
    for (const d of CAMPAIGN_DESTINATIONS) {
      expect(starterCaption({ platform: 'x', destinationLabel: d.caption, url })).toContain(`Check out ${d.caption} at`)
    }
  })
})

describe('qr helpers', () => {
  it('qrSvg returns an svg document', async () => {
    const svg = await qrSvg('https://newchickentime.com/')
    expect(svg.trimStart().startsWith('<svg')).toBe(true)
  })

  it('qrPngDataUrl returns a png data url', async () => {
    expect(await qrPngDataUrl('https://newchickentime.com/')).toMatch(/^data:image\/png;base64,/)
  })
})
