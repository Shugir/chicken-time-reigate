import { describe, it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { DEFAULT_MARKETING_SETTINGS } from '@/lib/marketing-settings'
import { Counter, SocialTrackingForm } from './SocialTrackingForm'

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

  it('shows the AI setup note and disables Generate until DEEPINFRA_API_KEY is set', () => {
    const off = render()
    expect(off).toContain('AI social post writer')
    expect(off).toContain('add <code class="text-zinc-100">DEEPINFRA_API_KEY</code> in Vercel')
    expect(off).toMatch(/<button[^>]*disabled=""[^>]*>(?:(?!<button).)*Generate post/)
    const on = renderToStaticMarkup(<SocialTrackingForm initial={DEFAULT_MARKETING_SETTINGS} deals={[]} aiEnabled />)
    expect(on).not.toContain('DEEPINFRA_API_KEY')
    expect(on).not.toMatch(/<button[^>]*disabled=""[^>]*>(?:(?!<button).)*Generate post/)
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

  it('starts the default caption with a natural phrase, not the page label', () => {
    const html = render()
    expect(html).toContain('Check out our website at Chicken Time Reigate')
    expect(html).not.toContain('Check out Home')
  })

  it('opens clean on legacy saved values', () => {
    const html = render({ facebook_url: 'https://facebook.com', gsc_verification: '<meta name="google-site-verification" content="abcDEF123_-xyz" />' })
    expect(html).not.toContain('Unsaved changes')
  })

  it('does not show live social errors before the field is left', () => {
    const html = render({ instagram_url: 'https://evil.example/instagram.com' })
    expect(html).not.toContain('Instagram link must be')
    expect(html).not.toContain('role="alert"')
  })

  it('previews a saved WhatsApp number in +44 form', () => {
    expect(render({ whatsapp_number: '447123456789' })).toContain('+44 7123 456789')
  })
})

describe('Counter', () => {
  const live = (html: string) => html.match(/aria-live="polite">([^<]*)</)?.[1]

  it('shows the count but announces nothing far from the limit', () => {
    const html = renderToStaticMarkup(<Counter value="hello" max={90} />)
    expect(html).toContain('5/90')
    expect(live(html)).toBe('')
  })

  it('announces characters left near the limit and the overrun past it', () => {
    expect(live(renderToStaticMarkup(<Counter value={'x'.repeat(80)} max={90} />))).toBe('10 characters left')
    expect(live(renderToStaticMarkup(<Counter value={'x'.repeat(93)} max={90} />))).toBe('3 characters over the limit')
  })
})
