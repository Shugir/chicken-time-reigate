import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/marketing-settings-server', () => ({ getStoreBasics: async () => ({ contact_phone: null }) }))

import { buildOrderConfirmedHtml, buildContactHtml, trackingUrl } from './email'

const order = { id: 'abc-123-def456', customer_name: 'Sam <b>', total_amount: 12.5, delivery_address: null, items: [] }

describe('buildOrderConfirmedHtml', () => {
  it('shows the logo by absolute URL and links to the live tracking page', () => {
    const html = buildOrderConfirmedHtml(order, '01737 123456')
    expect(html).toContain('src="https://newchickentime.com/email-logo.png"')
    expect(trackingUrl(order.id)).toBe('https://newchickentime.com/track/abc-123-def456')
    expect(html).toContain('href="https://newchickentime.com/track/abc-123-def456"')
    expect(html).toContain('Track Your Order')
    expect(html).not.toContain('🍗')
    expect(html).not.toContain('start cooking')
  })

  it('shows the store phone, and omits the call line when none is set', () => {
    expect(buildOrderConfirmedHtml(order, '01737 123456')).toContain('Call <strong style="color:#374151;">01737 123456</strong>')
    const noPhone = buildOrderConfirmedHtml(order, '  ')
    expect(noPhone).not.toContain('Call ')
    expect(noPhone).not.toContain('01737 000 000')
  })

  it('escapes customer-supplied text', () => {
    expect(buildOrderConfirmedHtml(order, null)).toContain('Hi Sam &lt;b&gt;,')
  })
})

describe('buildContactHtml', () => {
  it('escapes the submission', () => {
    const html = buildContactHtml({ name: 'A', email: 'a@b.test', subject: 'S', message: '<script>x</script>' })
    expect(html).toContain('&lt;script&gt;')
    expect(html).not.toContain('<script>')
  })
})
