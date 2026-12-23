import { describe, it, expect, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

let pathname = '/'
vi.mock('next/navigation', () => ({
  usePathname: () => pathname,
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock('@/lib/supabase-browser', () => ({ supabase: { auth: {} } }))
vi.mock('@/components/fulfillment/FulfillmentSwitch', () => ({
  FulfillmentBar: () => <div data-testid="fulfillment-bar" />,
  FulfillmentSwitch: () => null,
}))

import { SiteChrome } from '@/components/SiteChrome'

describe('SiteChrome Delivery / Collection bar', () => {
  it.each([
    ['/', 0], ['/about', 0], ['/checkout', 0], ['/orders', 0], ['/admin/settings', 0],
    ['/deals', 1], ['/deals/abc', 1], ['/order', 1], ['/order/deal/abc', 1], ['/order/customize/abc', 1],
  ])('on %s shows %i', (at, bars) => {
    pathname = at
    const html = renderToStaticMarkup(<SiteChrome>page</SiteChrome>)
    expect(html.split('data-testid="fulfillment-bar"').length - 1).toBe(bars)
  })
})
