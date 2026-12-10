import { describe, it, expect } from 'vitest'
import { shouldShowFloatingWhatsApp, isDealBuilderPath } from './floating-whatsapp'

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

describe('isDealBuilderPath', () => {
  it('is true on the two deal builders that lift the cart pill above a bottom bar', () => {
    expect(isDealBuilderPath('/deals/abc')).toBe(true)
    expect(isDealBuilderPath('/order/deal/abc')).toBe(true)
  })
  it('is false on the deals list and elsewhere', () => {
    expect(isDealBuilderPath('/deals')).toBe(false)
    expect(isDealBuilderPath('/order')).toBe(false)
    expect(isDealBuilderPath('/deals/abc/extra')).toBe(false)
    expect(isDealBuilderPath(null)).toBe(false)
  })
})
