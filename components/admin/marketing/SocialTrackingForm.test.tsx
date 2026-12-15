import { describe, it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { DEFAULT_MARKETING_SETTINGS } from '@/lib/marketing-settings'
import { Counter, SocialTrackingForm } from './SocialTrackingForm'

const DEAL = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const studio = (aiEnabled = false) => ({
  deals: [{ id: DEAL, name: 'Wing Wednesday', price: 5.99, imageUrl: 'https://sb.test/wings.jpg' }],
  menuItems: [{ id: '99999999-bbbb-4ccc-8ddd-eeeeeeeeeeee', name: 'Zinger Burger', price: 4.5, imageUrl: null }],
  aiEnabled,
  textModels: ['meta-llama/Llama-3.3-70B-Instruct-Turbo', 'deepseek-ai/DeepSeek-V3'],
  imageModels: ['black-forest-labs/FLUX-1-schnell'],
})
const render = (overrides = {}, aiEnabled = false) =>
  renderToStaticMarkup(<SocialTrackingForm initial={{ ...DEFAULT_MARKETING_SETTINGS, ...overrides }} studio={studio(aiEnabled)} />)

describe('SocialTrackingForm', () => {
  it('renders every card with its required copy', () => {
    const html = render()
    for (const text of [
      'Social media profiles', 'Blank profiles are hidden on the website', 'WhatsApp click-to-chat',
      'Ad pixels &amp; analytics', 'Covers Facebook and Instagram ads', 'Scripts only load after a visitor accepts cookies',
      'Google Tag Manager ID', 'Google Search Console verification', 'AI Campaign Studio', 'Site-wide default share card',
      'newchickentime.com/c/', 'Test WhatsApp link',
    ]) expect(html).toContain(text)
  })

  it('replaces the old share preview, promo link and AI post writer cards', () => {
    const html = render()
    for (const gone of ['Social share preview', 'Promo link &amp; QR', 'AI social post writer']) expect(html).not.toContain(gone)
  })

  it('labels every social input', () => {
    const html = render()
    for (const id of ['facebook_url', 'instagram_url', 'tiktok_url', 'x_url', 'youtube_url']) {
      expect(html).toContain(`for="${id}"`)
      expect(html).toContain(`id="${id}"`)
    }
  })

  it('keeps the default share card collapsed until opened', () => {
    const html = render({ og_title: 'Saved title' })
    expect(html).toContain('aria-expanded="false"')
    expect(html).toContain('Saved title')
    expect(html).not.toContain('id="og_title"')
  })

  it('shows the AI setup note and disables Build until DEEPINFRA_API_KEY is set', () => {
    const off = render()
    expect(off).toContain('add <code class="text-zinc-100">DEEPINFRA_API_KEY</code> in Vercel')
    expect(off).toMatch(/<button[^>]*disabled=""[^>]*>(?:(?!<button).)*Build Campaign with AI/)
    const on = render({}, true)
    expect(on).not.toContain('DEEPINFRA_API_KEY')
    expect(on).not.toMatch(/<button[^>]*disabled=""[^>]*>(?:(?!<button).)*Build Campaign with AI/)
  })

  it('offers pages, live deals and menu items with live prices, and the model pickers', () => {
    const html = render()
    expect(html).toContain(`value="deal:${DEAL}"`)
    expect(html).toContain('Wing Wednesday – £5.99')
    expect(html).toContain('Zinger Burger – £4.50')
    expect(html).toContain('DeepSeek-V3')
    expect(html).toContain('FLUX-1-schnell')
    expect(html).toContain('Generate with FLUX')
    expect(html).toContain('Upload photo')
    for (const tab of ['WhatsApp', 'Facebook', 'X']) expect(html).toContain(`>${tab}</button>`)
    expect(html).not.toContain('Unsaved changes')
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
