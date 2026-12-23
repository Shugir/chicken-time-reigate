import { describe, it, expect, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

let pathname = '/about'
vi.mock('next/navigation', () => ({ usePathname: () => pathname }))
vi.mock('@/lib/supabase-browser', () => ({ supabase: { auth: {} } }))

import { SiteHeader } from '@/components/SiteHeader'
import { HeaderCartButton } from '@/components/Cart/HeaderCartButton'

const count = (html: string, needle: string) => html.split(needle).length - 1

describe('SiteHeader cart button', () => {
  it('always renders exactly one cart button, even with an empty cart', () => {
    const html = renderToStaticMarkup(<SiteHeader />)
    expect(count(html, 'data-testid="header-cart"')).toBe(1)
    expect(html).toContain('aria-label="Open cart"')
  })

  it('sits beside the sign-in buttons, outside the hidden-on-mobile auth group', () => {
    const html = renderToStaticMarkup(<SiteHeader />)
    const cartAt = html.indexOf('data-testid="header-cart"')
    expect(cartAt).toBeGreaterThan(html.indexOf('href="/sign-up"'))
    expect(cartAt).toBeLessThan(html.indexOf('aria-label="Open menu"'))
  })

  it('lists Deals before Menu', () => {
    const html = renderToStaticMarkup(<SiteHeader />)
    expect(html.indexOf('>Menu<')).toBeGreaterThan(-1)
    expect(html.indexOf('>Deals<')).toBeLessThan(html.indexOf('>Menu<'))
  })
})

describe('SiteHeader quick tabs', () => {
  it.each([
    ['/about', null], ['/deals', 'Deals'], ['/deals/abc', 'Deals'], ['/order/deal/abc', 'Deals'],
    ['/order', 'Menu'], ['/order/customize/abc', 'Menu'], ['/orders', null],
  ])('on %s the active tab is %s', (at, active) => {
    pathname = at
    const html = renderToStaticMarkup(<SiteHeader />)
    const tabs = html.match(/<nav aria-label="Deals and menu".*?<\/nav>/)![0]
    expect(tabs.replace(/<[^>]+>/g, ' ').trim().split(/\s+/)).toEqual(['Deals', 'Menu'])
    expect(tabs.match(/<a[^>]*aria-current="page"[^>]*>(\w+)/)?.[1] ?? null).toBe(active)
  })
})

describe('HeaderCartButton', () => {
  it('shows no badge when the cart is empty', () => {
    const html = renderToStaticMarkup(<HeaderCartButton count={0} onClick={() => {}} />)
    expect(html).not.toMatch(/>0</)
    expect(html).toContain('aria-label="Open cart"')
  })

  it('shows the item count when the cart has items', () => {
    const html = renderToStaticMarkup(<HeaderCartButton count={3} onClick={() => {}} />)
    expect(html).toContain('>3<')
    expect(html).toContain('aria-label="Open cart, 3 items"')
  })

  it('caps a large count', () => {
    expect(renderToStaticMarkup(<HeaderCartButton count={150} onClick={() => {}} />)).toContain('>99+<')
  })
})
