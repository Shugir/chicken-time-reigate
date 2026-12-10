import { describe, it, expect } from 'vitest'
import { shouldShowFloatingWhatsApp, hasFixedBottomBarPath, floatingWhatsAppLift } from './floating-whatsapp'

describe('shouldShowFloatingWhatsApp', () => {
  it.each(['/', '/order', '/deals', '/deals/abc', '/contact', '/about', '/checkout-faq', '/tracker'])('shows on %s', (p) => {
    expect(shouldShowFloatingWhatsApp(p)).toBe(true)
  })

  it.each([
    '/admin', '/admin/marketing', '/kitchen', '/kitchen/x', '/dispatch', '/dispatch/1',
    '/driver', '/driver/run', '/maintenance', '/checkout', '/checkout/success', '/track/abc', '/track',
  ])('hides on %s', (p) => {
    expect(shouldShowFloatingWhatsApp(p)).toBe(false)
  })

  it('hides when the pathname is unknown', () => {
    expect(shouldShowFloatingWhatsApp(null)).toBe(false)
  })
})

describe('hasFixedBottomBarPath', () => {
  it('is true on pages with a mobile Add bar: deal builders and item customize', () => {
    expect(hasFixedBottomBarPath('/deals/abc')).toBe(true)
    expect(hasFixedBottomBarPath('/order/deal/abc')).toBe(true)
    expect(hasFixedBottomBarPath('/order/customize/42')).toBe(true)
  })
  it('is false on list pages and elsewhere', () => {
    expect(hasFixedBottomBarPath('/deals')).toBe(false)
    expect(hasFixedBottomBarPath('/order')).toBe(false)
    expect(hasFixedBottomBarPath('/order/customize')).toBe(false)
    expect(hasFixedBottomBarPath('/deals/abc/extra')).toBe(false)
    expect(hasFixedBottomBarPath(null)).toBe(false)
  })
})

describe('floatingWhatsAppLift', () => {
  it('lifts over bottom bars, over the /deals back-to-top button, otherwise none', () => {
    expect(floatingWhatsAppLift('/order/customize/42')).toBe('bottom-bar')
    expect(floatingWhatsAppLift('/deals/abc')).toBe('bottom-bar')
    expect(floatingWhatsAppLift('/order/deal/abc')).toBe('bottom-bar')
    expect(floatingWhatsAppLift('/deals')).toBe('deals-list')
    expect(floatingWhatsAppLift('/')).toBe('none')
    expect(floatingWhatsAppLift('/order')).toBe('none')
  })
})
