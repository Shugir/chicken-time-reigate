import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/marketing-settings-server', () => ({ getStoreBasics: async () => ({ contact_phone: null }) }))

import { buildOrderConfirmedHtml, buildContactHtml, buildStaffAddedHtml, trackingUrl } from './email'

describe('buildStaffAddedHtml', () => {
  it('names the portal, says to use the existing password, and escapes the name', () => {
    const html = buildStaffAddedHtml({ name: 'Jo <i>', roleLabel: 'Driver', portalLabel: 'Driver app', portalPath: '/driver' })
    expect(html).toContain('added as staff')
    expect(html).toContain('Chicken Time Reigate')
    expect(html).toContain('href="https://newchickentime.com/driver"')
    expect(html).toContain('existing email and password')
    expect(html).toContain('href="https://newchickentime.com/forgot-password"')
    expect(html).toContain('Hi Jo &lt;i&gt;,')
  })
})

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

describe('buildOrderConfirmedHtml logo', () => {
  it('uses the logo saved in store settings, escaped for the attribute', () => {
    const logo = 'https://abc.supabase.co/storage/v1/object/public/brand/logos/logo?t=1&x=2'
    const html = buildOrderConfirmedHtml(order, null, null, logo)
    expect(html).toContain('src="https://abc.supabase.co/storage/v1/object/public/brand/logos/logo?t=1&amp;x=2"')
    expect(html).not.toContain('email-logo.png')
  })

  it('falls back to the bundled email logo when none is saved', () => {
    expect(buildOrderConfirmedHtml(order, null, null, '  ')).toContain('src="https://newchickentime.com/email-logo.png"')
  })
})

describe('buildOrderConfirmedHtml VAT', () => {
  const withItems = { ...order, total_amount: 12, items: [{ name: 'Zinger', quantity: 1 }] }
  it('shows the included VAT under the total and the VAT number in the footer when on', () => {
    const html = buildOrderConfirmedHtml(withItems, null, { rate: 20, number: 'GB 123 456 789' })
    expect(html).toContain('Includes VAT (20%)')
    expect(html).toContain('£2.00')
    expect(html).toContain('VAT No: GB 123 456 789')
  })
  it('no VAT number line when none is set', () => {
    expect(buildOrderConfirmedHtml(withItems, null, { rate: 20, number: null })).not.toContain('VAT No')
  })
  it('nothing about VAT when off', () => {
    expect(buildOrderConfirmedHtml(withItems, null, null)).not.toMatch(/VAT/)
    expect(buildOrderConfirmedHtml(order, null)).not.toMatch(/VAT/)
  })
})
