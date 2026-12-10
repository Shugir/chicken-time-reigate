import { describe, it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { DEFAULT_MARKETING_SETTINGS } from '@/lib/marketing-settings'
import { SocialTrackingForm } from './SocialTrackingForm'

const render = (overrides = {}, deals = [{ id: 'abc-123', name: 'Wing Wednesday' }, { id: 'bad id', name: 'Broken' }]) =>
  renderToStaticMarkup(<SocialTrackingForm initial={{ ...DEFAULT_MARKETING_SETTINGS, ...overrides }} deals={deals} />)

describe('SocialTrackingForm', () => {
  it('renders every card with its required copy', () => {
    const html = render()
    for (const text of [
      'Social media profiles', 'Blank profiles are hidden on the website', 'WhatsApp click-to-chat',
      'Ad pixels &amp; analytics', 'Covers Facebook and Instagram ads', 'Scripts only load after a visitor accepts cookies',
      'Google Tag Manager ID', 'Google Search Console verification', 'Social share preview', 'newchickentime.com',
      'Promo link &amp; QR', 'Test WhatsApp link',
    ]) expect(html).toContain(text)
  })

  it('labels every social input', () => {
    const html = render()
    for (const id of ['facebook_url', 'instagram_url', 'tiktok_url', 'x_url', 'youtube_url']) {
      expect(html).toContain(`for="${id}"`)
      expect(html).toContain(`id="${id}"`)
    }
  })

  it('offers only safe active deals as promo destinations', () => {
    const html = render()
    expect(html).toContain('value="/deals/abc-123"')
    expect(html).toContain('Wing Wednesday')
    expect(html).not.toContain('Broken')
  })

  it('builds a tagged default promo link and hides the save bar when clean', () => {
    const html = render()
    expect(html).toContain('https://newchickentime.com/?utm_source=instagram&amp;utm_medium=social&amp;utm_campaign=promo')
    expect(html).not.toContain('Unsaved changes')
  })

  it('previews a saved WhatsApp number in +44 form', () => {
    expect(render({ whatsapp_number: '447123456789' })).toContain('+44 7123 456789')
  })
})
