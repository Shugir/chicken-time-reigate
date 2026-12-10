import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import type { ReactNode } from 'react'
import { ConsentGate } from './ConsentGate'
import { Analytics } from './Analytics'
import { resetCookieConsent } from './CookieConsent'

/**
 * No tracker markup may reach the page before the visitor presses Accept All.
 * Rendered with react-dom/server, like components/track/LiveStatusCard.test.tsx.
 */

// next/script injects on the client only, so server markup would be empty either
// way. Render it as a plain <script> so these tests see exactly what mounts.
vi.mock('next/script', () => ({
  default: ({ id, src, children }: { id?: string; src?: string; children?: ReactNode }) => (
    <script id={id} data-src={src}>{children}</script>
  ),
}))

const CONFIG = {
  ga4_measurement_id: 'G-ABC123XYZ',
  gtm_container_id:   'GTM-ABC123',
  meta_pixel_id:      '1234567890',
  tiktok_pixel_id:    'C4ABCDEFGHIJKLMNOPQR',
}

const TRACKERS = /googletagmanager|fbevents|analytics\.tiktok\.com/

afterEach(() => vi.unstubAllGlobals())

describe('Analytics', () => {
  it('renders nothing when not enabled', () => {
    expect(renderToStaticMarkup(<Analytics config={CONFIG} enabled={false} />)).toBe('')
  })
})

describe('ConsentGate', () => {
  it('shows the banner, and no tracker, with no stored choice', () => {
    const html = renderToStaticMarkup(<ConsentGate config={CONFIG} enabled />)
    expect(html).toContain('Accept All')
    expect(html).toContain('Essential Only')
    expect(html).not.toMatch(TRACKERS)
  })

  it('loads no tracker after "Essential Only" was stored', () => {
    vi.stubGlobal('window', { localStorage: { getItem: () => 'denied', setItem: () => {} } })
    const html = renderToStaticMarkup(<ConsentGate config={CONFIG} enabled />)
    expect(html).not.toContain('Accept All')
    expect(html).not.toMatch(TRACKERS)
  })

  it('mounts the trackers once "Accept All" was stored', () => {
    vi.stubGlobal('window', { localStorage: { getItem: () => 'granted', setItem: () => {} } })
    const html = renderToStaticMarkup(<ConsentGate config={CONFIG} enabled />)
    expect(html).not.toContain('Accept All')
    expect(html).toContain('id="tiktok-pixel"')
    expect(html).toContain('analytics.tiktok.com')
    expect(html).toContain('fbevents')
    expect(html).toContain('fbq.disablePushState=true')
    expect(html).toContain('googletagmanager')
  })

  it('renders nothing when no tracking is configured', () => {
    expect(renderToStaticMarkup(<ConsentGate config={CONFIG} enabled={false} />)).toBe('')
  })
})

describe('resetCookieConsent', () => {
  it('forgets the stored choice and reloads', () => {
    const removeItem = vi.fn()
    const reload = vi.fn()
    vi.stubGlobal('window', { localStorage: { removeItem }, location: { reload } })
    resetCookieConsent()
    expect(removeItem).toHaveBeenCalledWith('ct-consent-v1')
    expect(reload).toHaveBeenCalledOnce()
  })

  it('still reloads when storage is blocked', () => {
    const reload = vi.fn()
    vi.stubGlobal('window', { localStorage: { removeItem: () => { throw new Error('blocked') } }, location: { reload } })
    expect(() => resetCookieConsent()).not.toThrow()
    expect(reload).toHaveBeenCalledOnce()
  })
})
