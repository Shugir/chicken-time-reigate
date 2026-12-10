import { describe, it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { DEFAULT_MARKETING_SETTINGS } from '@/lib/marketing-settings'
import { SeoTab } from './SeoTab'

describe('SeoTab defaults card', () => {
  it('shows the default share image read-only with a link to Social & Tracking', () => {
    const html = renderToStaticMarkup(<SeoTab initial={{ ...DEFAULT_MARKETING_SETTINGS, default_og_image_url: 'http://old.example/og.jpg' }} />)
    expect(html).toContain('http://old.example/og.jpg')
    expect(html).not.toContain('value="http://old.example/og.jpg"')
    expect(html).toContain('href="/admin/marketing#share"')
    expect(html).toContain('Edit in Social &amp; Tracking → Social share preview')
  })
})
