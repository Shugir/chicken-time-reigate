import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/marketing-settings-server', () => ({ getStoreBasics: async () => ({ contact_phone: null }) }))

const resend = vi.fn()
vi.mock('resend', () => ({ Resend: class { emails = { send: resend } } }))

import { buildOrderConfirmedHtml, buildContactHtml, buildStaffAddedHtml, sendBookletEmail, sendVoucherEmail, sendWelcomeVoucherEmail, trackingUrl } from './email'
import { buildOrderReceipt } from './orders/email-receipt'
import { readUnsubscribeToken } from './marketing/unsubscribe-token'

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

const noSources = { vouchers: [], promo: null, reward: null }
const order = { id: 'abc-123-def456', customer_name: 'Sam <b>', total_amount: 12.5, delivery_address: null, receipt: buildOrderReceipt({ total_amount: 12.5 }, noSources) }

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
  const withItems = { ...order, total_amount: 12, receipt: buildOrderReceipt({ total_amount: 12, order_items: [{ id: 'z', item_name: 'Zinger', quantity: 1, unit_price: 12 }] }, noSources) }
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

describe('sendVoucherEmail', () => {
  const voucher = { userId: 'user-1', name: 'Jo <i>', code: '000000000018', title: '£5 OFF', subtitle: null, minOrderPence: 0, expiresAt: '2027-01-31T23:59:59Z' }
  const outcome = async (answer: unknown) => { resend.mockResolvedValueOnce(answer); return sendVoucherEmail('a@b.test', voucher, 'key-1') }
  beforeEach(() => { resend.mockReset(); vi.stubEnv('UNSUBSCRIBE_SECRET', 'secret') })
  afterEach(() => vi.unstubAllEnvs())

  it.each([
    ['a staff-issued voucher', () => sendVoucherEmail('a@b.test', voucher, 'key-1')],
    ['the welcome voucher', () => sendWelcomeVoucherEmail('a@b.test', voucher)],
    ['a booklet', () => sendBookletEmail('a@b.test', {
      userId: 'user-1', name: 'Jo', cover: { title: 'Winter', subtitle: null, headline_savings_text: null, theme_key: 'brand_red', footer_terms: null },
      // The link must outlive the last voucher, whichever slot that is.
      strips: ['2027-01-31T23:59:59Z', '2027-01-07T23:59:59Z'].map((expiresAt) => ({ code: '000000000018', badge: null, value: '£5 OFF', title: null, subtitle: null, validFrom: '2026-12-22T00:00:00Z', expiresAt, rules: 'No minimum' })),
    }, 'key-1')],
  ])('can be unsubscribed from in one click: %s', async (_name, go) => {
    vi.stubEnv('RESEND_API_KEY', 'test')
    resend.mockResolvedValue({ data: { id: 'm1' }, error: null })
    await go()
    await go()
    const [first, again] = resend.mock.calls.map(([message]) => message)
    expect(first.headers['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click')
    const [, token] = /^<https:\/\/newchickentime\.com\/api\/unsubscribe\?token=([^>]+)>$/.exec(first.headers['List-Unsubscribe'])!
    // Still good most of a year after the voucher itself has ended.
    expect(readUnsubscribeToken(token, Date.parse('2027-12-31'))).toEqual({ ok: true, userId: 'user-1' })
    expect(first.html).toContain(`<a href="https://newchickentime.com/unsubscribe?token=${token}"`)
    // The logo is partly white: dark behind it even where backgrounds are not printed.
    expect(first.html).toMatch(/<div style="[^"]*background:#111111;border-radius:12px;print-color-adjust:exact;-webkit-print-color-adjust:exact;">\s*<svg [^>]*><rect [^>]*fill="#111111"\/><\/svg>\s*<img [^>]*alt="Chicken Time Reigate"/)
    // A retry must be identical, or the mail provider refuses its idempotency key.
    expect(again).toEqual(first)
  })

  it('is a dry run without a mail key', async () => {
    vi.stubEnv('RESEND_API_KEY', '')
    expect(await sendVoucherEmail('a@b.test', voucher, 'key-1')).toEqual({ ok: false, id: null, dryRun: true })
    expect(resend).not.toHaveBeenCalled()
  })

  it('sends with its idempotency key, and not the welcome wording', async () => {
    vi.stubEnv('RESEND_API_KEY', 'test')
    expect(await outcome({ data: { id: 'm1' }, error: null })).toEqual({ ok: true, id: 'm1' })
    const [message, options] = resend.mock.calls[0]
    expect(options).toEqual({ idempotencyKey: 'key-1' })
    expect(message.html).toContain('Hi Jo &lt;i&gt;,')
    expect(message.html).toContain('0000-0000-0018')
    expect(message.html).not.toContain('Thanks for joining')
  })

  it('tells a refusal from an answer that never came', async () => {
    vi.stubEnv('RESEND_API_KEY', 'test')
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await outcome({ data: null, error: { name: 'validation_error', statusCode: 422 } })).toMatchObject({ ok: false, uncertain: false })
    expect(await outcome({ data: null, error: { name: 'rate_limit_exceeded', statusCode: 429 } })).toMatchObject({ uncertain: false })
    expect(await outcome({ data: null, error: { name: 'application_error', statusCode: null } })).toMatchObject({ uncertain: true })
    expect(await outcome({ data: null, error: { name: 'internal_server_error', statusCode: 500 } })).toMatchObject({ uncertain: true })
    expect(await outcome({ data: null, error: { name: 'invalid_idempotent_request', statusCode: 409 } })).toMatchObject({ uncertain: true })
  })
})
