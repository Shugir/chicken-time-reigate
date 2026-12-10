import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { ConsentGate } from './ConsentGate'
import { Analytics } from './Analytics'

/**
 * No tracker markup may reach the page before the visitor presses Accept All.
 * Rendered with react-dom/server, like components/track/LiveStatusCard.test.tsx.
 */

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

  it('renders nothing when no tracking is configured', () => {
    expect(renderToStaticMarkup(<ConsentGate config={CONFIG} enabled={false} />)).toBe('')
  })
})
