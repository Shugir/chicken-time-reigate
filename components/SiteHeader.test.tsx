import { describe, it, expect, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

vi.mock('next/navigation', () => ({ usePathname: () => '/about' }))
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
