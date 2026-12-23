import { describe, expect, it } from 'vitest'
import { checkBooklet, previewStrips, slotDays, toStrip, validityText, validityWindow } from './booklet'
import { buildBookletHtml } from './booklet-email'
import type { CampaignInput } from './campaign'
import { isPrintable, qrPath, toSheets, type PrintBatch } from './print'

const ID = '11111111-1111-4111-8111-111111111111'
const slot = { campaign_id: ID, label: ' WEEK 1 ', start_offset_days: 0, duration_days: 7 }
const booklet = { title: 'Winter', subtitle: '', headline_savings_text: 'WORTH £18', theme_key: 'brand_red', footer_terms: '', is_active: true, slots: [slot, { ...slot, label: '', start_offset_days: 7 }] }
const campaign: CampaignInput = {
  name: 'Staff name', customer_title: 'Any order', customer_subtitle: null, offer_type: 'fixed_cart', discount_pence: 500, discount_percent: null, max_discount_pence: null,
  min_order_pence: 2000, applicable_deal_ids: [], applicable_item_ids: [], free_item_id: null, order_channel: 'pickup', valid_days_of_week: [0, 1, 2, 3, 4, 5, 6], valid_time_start: null,
  valid_time_end: null, first_order_only: false, stackable: true, combines_with_codes: false, default_max_uses: 5,
}
const window = validityWindow('2026-12-22', '2026-12-28')
const strip = (over: Partial<CampaignInput> = {}) => toStrip({ ...campaign, ...over }, { code: '000000000018', label: 'WEEK 1', ...window })

describe('checkBooklet', () => {
  it('tidies a good one', () => {
    expect(checkBooklet(booklet)).toEqual({ ok: true, value: { ...booklet, subtitle: null, footer_terms: null, slots: [{ ...slot, label: 'WEEK 1' }, { ...slot, label: null, start_offset_days: 7 }] } })
  })
  it.each([
    [{ title: ' ' }, 'title'], [{ headline_savings_text: 'x'.repeat(25) }, 'headline_savings_text'], [{ theme_key: 'pink' }, 'theme_key'], [{ footer_terms: 'x'.repeat(301) }, 'footer_terms'],
    [{ slots: [slot] }, 'slots'], [{ slots: Array(5).fill(slot) }, 'slots'], [{ slots: 'x' }, 'slots'],
    [{ slots: [slot, { ...slot, campaign_id: '' }] }, 'slot-1-campaign'], [{ slots: [slot, null] }, 'slot-1-campaign'], [{ slots: [{ ...slot, label: 'x'.repeat(21) }, slot] }, 'slot-0-label'],
    [{ slots: [{ ...slot, start_offset_days: -1 }, slot] }, 'slot-0-start'], [{ slots: [{ ...slot, duration_days: 0 }, slot] }, 'slot-0-duration'], [{ slots: [{ ...slot, duration_days: 1.5 }, slot] }, 'slot-0-duration'],
  ])('refuses %j', (over, field) => expect(checkBooklet({ ...booklet, ...over })).toMatchObject({ ok: false, field }))
})

describe('slot dates', () => {
  it('runs each voucher for its own whole days, across a month end and the clock change', () => {
    expect(slotDays({ start_offset_days: 0, duration_days: 7 }, '2026-12-28')).toEqual({ from: '2026-12-28', until: '2027-01-03' })
    expect(slotDays({ start_offset_days: 7, duration_days: 1 }, '2026-12-28')).toEqual({ from: '2027-01-04', until: '2027-01-04' })
    const { from, until } = slotDays({ start_offset_days: 1, duration_days: 2 }, '2027-03-26')
    expect(validityWindow(from, until)).toEqual({ validFrom: '2027-03-27T00:00:00.000Z', expiresAt: '2027-03-28T22:59:59.000Z' })
  })
  it('previews only the slots that are filled in', () => {
    const slots = [slot, { ...slot, campaign_id: '' }, { ...slot, duration_days: NaN }]
    expect(previewStrips(slots, [{ ...campaign, id: ID }], '2026-12-22')).toEqual([strip()])
  })
})

describe('toStrip', () => {
  it('leads with the value, and keeps staff wording and use limits off the paper', () => {
    expect(strip()).toMatchObject({ value: '£5 OFF', title: 'Any order', badge: 'WEEK 1', rules: 'Min £20.00 · Collection only' })
    expect(strip({ offer_type: 'free_item' }).value).toBe('FREE ITEM')
    expect(strip({ customer_title: '£5 off' }).title).toBeNull()
    expect(validityText(strip())).toBe('Valid 22 Dec 2026 – 28 Dec 2026')
    expect(validityText(validityWindow('2027-07-01', '2027-07-01'))).toBe('Valid 1 Jul 2027 only')
  })
})

describe('print sheets', () => {
  const voucher = (n: number, group: string | null, name: string | null = null) => ({
    code: String(n), group_id: group, slot_label: null, valid_from: window.validFrom, expires_at: window.expiresAt, customer_name: name, campaign,
  })
  const cover = { title: 'Winter', subtitle: null, headline_savings_text: null, theme_key: 'forest', footer_terms: 'My terms.' }
  const batch = (over: Partial<PrintBatch>): PrintBatch => ({ batch_name: 'B', issuance_mode: 'anonymous_print', booklet: null, left_out: 0, vouchers: [], ...over })
  const codes = (b: PrintBatch) => toSheets(b).map((s) => s.strips.map((x) => x.code))

  it('gives each booklet its own sheet, named when it belongs to somebody', () => {
    const sheets = toSheets(batch({ booklet: cover, issuance_mode: 'bulk_segment', vouchers: [voucher(1, 'a', ' Jane  Smith'), voucher(2, 'a', ' Jane  Smith'), voucher(3, 'b', '')] }))
    expect(sheets.map((s) => [s.firstName, s.strips.map((x) => x.code)])).toEqual([['Jane', ['1', '2']], [null, ['3']]])
    expect(sheets[0].cover.footer_terms).toMatch(/^My terms\. .*sign in/)
    expect(toSheets(batch({ booklet: cover, vouchers: [voucher(1, 'a')] }))[0].cover.footer_terms).toBe('My terms.')
  })
  it('tiles a single campaign four to a sheet, losing none', () => {
    expect(codes(batch({ vouchers: [1, 2, 3, 4, 5, 6].map((n) => voucher(n, null)) }))).toEqual([['1', '2', '3', '4'], ['5', '6']])
    expect(codes(batch({}))).toEqual([])
  })
  it('offers printing for booklets and print batches that still have live codes', () => {
    const b = { booklet_id: null, issuance_mode: 'anonymous_print', issued: 3, revoked: 0 } as const
    expect(isPrintable(b)).toBe(true)
    expect(isPrintable({ ...b, revoked: 3 })).toBe(false)
    expect(isPrintable({ ...b, issuance_mode: 'bulk_segment' })).toBe(false)
    expect(isPrintable({ ...b, issuance_mode: 'bulk_segment', booklet_id: ID })).toBe(true)
  })
})

describe('qrPath', () => {
  it('draws exactly the dark modules of the code', async () => {
    const { default: QRCode } = await import('qrcode')
    const url = 'https://newchickentime.com/?voucher=000000000018'
    const { data, size } = QRCode.create(url, { errorCorrectionLevel: 'M' }).modules
    const drawn = new Uint8Array(size * size)
    const { path, size: grid } = qrPath(url)
    for (const [, x, y, w] of path.matchAll(/M(\d+) (\d+)h(\d+)v1H\1z/g)) drawn.fill(1, +y * size + +x, +y * size + +x + +w)
    expect(grid).toBe(size)
    expect([...drawn]).toEqual([...data].map(Number))
  })
})

describe('buildBookletHtml', () => {
  const later = toStrip({ ...campaign, customer_title: '<b>Wings</b>' }, { code: '482910537741', label: 'NEXT WEEK', ...validityWindow('2026-12-29', '2027-01-04') })
  const html = buildBookletHtml({ name: 'Jo <i>', cover: { title: 'A & B', subtitle: null, headline_savings_text: 'WORTH £18', theme_key: 'x', footer_terms: null }, strips: [strip(), later] }, 'https://x/logo.png', 'https://x/u?token=t')
  it('has a card per voucher with its code, dates and own link', () => {
    expect(html).toContain('0000-0000-0018')
    expect(html).toContain('4829-1053-7741')
    expect(html.match(/href="https:\/\/newchickentime\.com\/\?voucher=\d{12}"/g)).toHaveLength(2)
    expect(html.match(/Apply Offer Now/g)).toHaveLength(2)
    expect(html.match(/Unlocks/g)).toHaveLength(1)
    expect(html).toContain('Unlocks 29 December')
    expect(html).toContain('WORTH £18')
    expect(html).toContain('href="https://x/u?token=t"')
  })
  it('escapes everything staff and customers type', () => {
    expect(html).toContain('Hi Jo &lt;i&gt;,')
    expect(html).toContain('A &amp; B')
    expect(html).not.toContain('<b>Wings')
  })
})
