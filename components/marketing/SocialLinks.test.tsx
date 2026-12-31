import { describe, it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { SocialLinks } from './SocialLinks'

describe('SocialLinks', () => {
  it('renders nothing when no socials are configured', () => {
    expect(renderToStaticMarkup(<SocialLinks socials={[]} />)).toBe('')
  })

  it('renders only the configured platforms as safe new-tab links', () => {
    const html = renderToStaticMarkup(<SocialLinks socials={[
      { platform: 'instagram', label: 'Instagram', url: 'https://instagram.com/ct' },
      { platform: 'tiktok',    label: 'TikTok',    url: 'https://www.tiktok.com/@ct' },
    ]} />)
    expect(html).toContain('<ul aria-label="Social media"')
    expect(html.match(/<a /g)).toHaveLength(2)
    expect(html).toContain('href="https://instagram.com/ct"')
    expect(html).toContain('href="https://www.tiktok.com/@ct"')
    expect(html).toContain('aria-label="New Chicken Time on Instagram (opens in new tab)"')
    expect(html).toContain('aria-label="New Chicken Time on TikTok (opens in new tab)"')
    expect(html.match(/target="_blank"/g)).toHaveLength(2)
    expect(html.match(/rel="noopener noreferrer"/g)).toHaveLength(2)
    expect(html).not.toMatch(/Facebook|YouTube|on X /)
  })
})
