import { test, expect, type Page, type Route } from '@playwright/test'

/**
 * Voucher admin (/admin/vouchers): campaigns, booklets, issuing and emailing, batches, printing,
 * analytics and the code inspector.
 *
 * The access checks hit the real routes. Everything else stubs them with the shapes they
 * really return, so that they leave nothing behind in the local database. The routes are covered by lib/vouchers/*.test.ts and the database functions by
 * supabase/tests/voucher_admin.sql, voucher_booklets.sql and voucher_deletes.sql.
 */

const EMAIL = process.env.E2E_ADMIN_EMAIL
const PASSWORD = process.env.E2E_ADMIN_PASSWORD
const DAY = 86_400_000
const at = (ms: number) => new Date(Date.now() + ms).toISOString()
const uuid = (n: number) => `${String(n).repeat(8)}-1111-4111-8111-111111111111`

type Body = Record<string, unknown>
const campaign = (over: Body = {}) => ({
  id: uuid(1), name: 'Autumn £5', customer_title: '£5 OFF', customer_subtitle: 'Thanks for being a regular', offer_type: 'fixed_cart', discount_pence: 500,
  discount_percent: null, max_discount_pence: null, min_order_pence: 2000, applicable_deal_ids: [], applicable_item_ids: [], free_item_id: null, order_channel: 'pickup',
  valid_days_of_week: [0, 1, 2, 3, 4, 5, 6], valid_time_start: null, valid_time_end: null, first_order_only: false, stackable: true, combines_with_codes: false, default_max_uses: 1,
  is_active: true, is_signup_offer: false, created_at: at(-DAY), issued: 0, ...over,
})
const batch = (over: Body = {}) => ({
  id: uuid(5), batch_name: 'Spring leaflets', issuance_mode: 'anonymous_print', booklet_id: null, offer_name: 'Autumn £5', created_at: at(-DAY), issued: 250, redeemed: 12, revoked: 0,
  emails_sent: 0, emails_unsent: 0, emails_failed: 0, emails_unconfirmed: 0, ...over,
})
const voucher = (over: Body = {}) => ({
  id: 'v1', code: '000000000018', status: 'active', max_uses: 2, uses_count: 1, valid_from: at(-10 * DAY), expires_at: at(20 * DAY), claimed_at: null, created_at: at(-10 * DAY),
  assigned_user_id: uuid(7), owner: { user_id: uuid(7), email: 'jane.a.very.long.address@example-restaurant-group.co.uk', full_name: 'Jane Smith', phone: '07700 900123' },
  voucher_campaigns: campaign(), voucher_batches: { batch_name: 'VIP thank you' },
  voucher_redemptions: [
    { id: 'r1', order_id: 'o1', state: 'redeemed', discount_pence: 500, source_channel: 'manual', reserved_until: at(-DAY), redeemed_at: at(-DAY), created_at: at(-DAY), orders: { short_ref: 'e470a1', status: 'delivered', total_amount: 18.5 } },
  ], ...over,
})
const FREE_DELIVERY = campaign({ id: uuid(2), name: 'Free drop', customer_title: 'Free delivery on us', offer_type: 'free_delivery', discount_pence: null, min_order_pence: 1500, order_channel: 'delivery' })
const booklet = (over: Body = {}) => ({
  id: uuid(8), title: 'Winter booklet', subtitle: null, headline_savings_text: 'WORTH £18', theme_key: 'brand_red', footer_terms: null, is_active: true, batches: 0,
  slots: [{ campaign_id: uuid(1), label: 'WEEK 1', start_offset_days: 0, duration_days: 7 }, { campaign_id: uuid(2), label: 'WEEK 2', start_offset_days: 7, duration_days: 7 }], ...over,
})
/** Like the shop's own logo: wide, and part of it white. */
const LOGO = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="700" height="80" font-family="Arial" font-weight="900" font-size="76"><text y="66" fill="#e4002b" textLength="470">CHICKEN</text><text x="490" y="66" fill="#fff" textLength="210">TIME</text></svg>')}`
/** What the print API answers: `count` booklets of `each` vouchers. */
const printJob = (count: number, each: number) => ({
  name: 'Winter leaflets', leftOut: 1, shop: { address: '12 High Street, Reigate RH2 9AY', phone: '01737 123456', logoUrl: LOGO },
  sheets: Array.from({ length: count }, (_, i) => ({
    cover: { title: 'Winter booklet', subtitle: 'A little thank you', headline_savings_text: 'WORTH £18', theme_key: 'brand_red', footer_terms: null },
    firstName: i === 0 ? 'Jane' : null, perSheet: each,
    strips: Array.from({ length: each }, (_, n) => ({
      code: '000000000018', badge: `WEEK ${n + 1}`, value: n % 2 ? 'FREE DELIVERY' : '£5 OFF', title: 'Any bucket meal for the whole family', subtitle: null,
      validFrom: at(n * 7 * DAY), expiresAt: at((n + 1) * 7 * DAY), rules: 'Min £20.00 · Up to £4.50 · Collection only · Mon, Tue, Wed 12:00–17:00 · First order only',
    })),
  })),
})
const performance = (over: Body = {}) => ({ issued: 0, used: 0, redeemed: 0, discount_pence: 0, revenue_pence: 0, rate: null, roi: null, ...over })
const analytics = (over: Body = {}) => ({
  total: performance({ issued: 1250, used: 150, redeemed: 163, discount_pence: 81500, revenue_pence: 366750, rate: 12, roi: 4.5 }),
  channels: ['Auto signup', 'Single / segment email', 'Booklet email', 'Anonymous A5 print'].map((label, i) => ({ ...performance(i ? { issued: 10, redeemed: 1, rate: 10, discount_pence: 500, revenue_pence: 2000, roi: 4 } : {}), id: `c${i}`, label })),
  top: [{ ...performance({ issued: 40, redeemed: 9, rate: 20, discount_pence: 4500, revenue_pence: 21000, roi: 4.7 }), id: 't1', is_booklet: true, name: 'Winter booklet' }],
  aov: { voucher: 2250, regular: 1800, voucherOrders: 163, regularOrders: 900, upliftPercent: 25 }, ...over,
})
const DEALS = [{ id: uuid(3), name: 'Family Bucket', price: 22.99, is_active: true }, { id: uuid(4), name: 'Single Platter', price: 20.99, is_active: true }]
const ITEMS = [
  { id: uuid(6), name: 'Fries', category: 'sides', price: 2.5, is_available: true }, { id: uuid(7), name: 'Coleslaw', category: 'sides', price: 1.5, is_available: true },
  { id: uuid(9), name: 'Cola', category: 'drinks', price: 1.2, is_available: true },
]

const NOTHING_USED = { archived: false, deleted_codes: 0, archived_codes: 0, deleted_batches: 0, archived_batches: 0, booklets: 0, booklets_switched_off: 0 }

/** A stand-in for /api/admin/vouchers that remembers what it was told. */
async function stubApi(page: Page, start: { campaigns?: Body[]; booklets?: Body[]; batches?: Body[]; vouchers?: Body[]; preview?: Body; customer?: Body; send?: (call: number) => Body } = {}) {
  const state = { campaigns: start.campaigns ?? [campaign()], booklets: start.booklets ?? [], batches: start.batches ?? [batch()], vouchers: start.vouchers ?? [voucher()], calls: [] as { key: string; body: Body }[] }
  let sends = 0
  await page.route('**/api/admin/vouchers/**', async (route: Route) => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname.replace('/api/admin/vouchers/', '')
    const body = (request.postDataJSON() ?? {}) as Body
    const key = `${request.method()} ${path}`
    state.calls.push({ key, body })
    const reply = (json: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(json) })

    if (key === 'GET campaigns') return reply({ campaigns: state.campaigns, deals: DEALS, items: ITEMS })
    if (key === 'POST campaigns') { state.campaigns.unshift(campaign({ ...body, id: uuid(2) })); return reply({}, 201) }
    if (key === 'PUT campaigns/signup') { state.campaigns = state.campaigns.map((c) => ({ ...c, is_signup_offer: c.id === body.campaign_id })); return reply({}) }
    if (key.startsWith('PATCH campaigns/')) { state.campaigns = state.campaigns.map((c) => (path.endsWith(String(c.id)) ? { ...c, ...body } : c)); return reply({}) }
    if (key === 'GET booklets') return reply({ booklets: state.booklets })
    if (key === 'POST booklets') { state.booklets.unshift(booklet({ ...body })); return reply({ id: uuid(8) }, 201) }
    if (key.startsWith('PATCH booklets/')) { state.booklets = state.booklets.map((b) => (path.endsWith(String(b.id)) ? { ...b, ...body } : b)); return reply({ id: uuid(8) }) }
    if (key === 'GET delete-preview') return reply({ ...NOTHING_USED, blocked: null, ...start.preview })
    if (key.startsWith('DELETE ')) {
      const keep = (row: Body) => !path.endsWith(String(row.id)) && path !== row.code
      state.campaigns = state.campaigns.filter(keep); state.booklets = state.booklets.filter(keep); state.batches = state.batches.filter(keep); state.vouchers = state.vouchers.filter(keep)
      return reply({ ...NOTHING_USED, ...start.preview })
    }
    if (key === 'GET analytics') return reply(url.searchParams.get('range') === '7d' ? analytics({ total: performance(), top: [] }) : analytics())
    if (path.endsWith('/print')) return reply(printJob(3, 4))
    if (key === 'GET batches') return reply({ batches: state.batches })
    if (key === 'POST batches') {
      const email = body.delivery === 'email'
      const made = batch({ id: body.id, batch_name: body.name, issuance_mode: 'bulk_segment', issued: 42, redeemed: 0, emails_unsent: email ? 30 : 0 })
      state.batches.unshift(made)
      return reply({ batch: made }, 201)
    }
    if (path.endsWith('/send')) return reply({ run: at(0), ...start.send?.(sends++) })
    if (path.endsWith('/revoke')) {
      state.batches = state.batches.map((b) => (path.includes(String(b.id)) ? { ...b, revoked: b.issued } : b))
      return reply({ revoked: 250, batch: state.batches.find((b) => path.includes(String(b.id))) })
    }
    if (key === 'GET audience') {
      const [customers, emailable] = { all: [310, 120], lapsed_30: [42, 30], vip_5: [9, 0], no_orders: [0, 0] }[url.searchParams.get('segment')!]!
      return reply({ customers, emailable })
    }
    if (key === 'POST audience') return reply({ customers: [{ ...(voucher().owner as Body), email_opt_in: false, email_unsubscribed: false, ...start.customer }] })
    if (key === 'POST lookup') return reply({ vouchers: state.vouchers, customers: [] })
    if (key.startsWith('PATCH ')) {
      const was = state.vouchers[0]
      const now = { extend: { expires_at: at(27 * DAY) }, add_use: { max_uses: 3 }, pause: { status: 'paused' }, resume: { status: 'active' }, revoke: { status: 'revoked' } }[String(body.action)]
      state.vouchers = [{ ...was, ...now }]
      return reply({ voucher: state.vouchers[0] })
    }
    return reply({ error: `Not stubbed: ${key}` }, 500)
  })
  return state
}

async function signIn(page: Page, email: string) {
  await page.goto('/sign-in', { waitUntil: 'domcontentloaded' })
  // A slow page can still be starting up, and clears what was typed before it was ready: try again.
  await expect(async () => {
    if (new URL(page.url()).pathname.startsWith('/sign-in')) {
      await page.getByLabel(/email/i).first().fill(email, { timeout: 2000 })
      await page.getByLabel(/password/i).first().fill(PASSWORD!, { timeout: 2000 })
      await page.getByRole('button', { name: /sign in|log in/i }).first().click({ timeout: 2000 })
    }
    await page.waitForURL((url) => !url.pathname.startsWith('/sign-in'), { timeout: 8000 })
  }).toPass({ timeout: 45_000 })
}
async function expectNoOverflow(page: Page) {
  const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(extra, 'no horizontal page scroll').toBeLessThanOrEqual(1)
}
const shot = async (page: Page, name: string) => {
  await expectNoOverflow(page)
  await page.screenshot({ path: `e2e/__screenshots__/admin-vouchers-${name}-${test.info().project.name}.png`, fullPage: true })
}

test('visitors are turned away from the page and the API', async ({ page, request }) => {
  expect((await request.get('/api/admin/vouchers/campaigns')).status()).toBe(401)
  expect((await request.post('/api/admin/vouchers/lookup', { data: { q: '000000000018' } })).status()).toBe(401)
  await page.goto('/admin/vouchers')
  await expect(page.getByRole('heading', { name: 'Vouchers', exact: true })).toHaveCount(0)
})

test.describe('Voucher admin', () => {
  test.skip(!EMAIL || !PASSWORD, 'E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD not set')
  test.beforeEach(async ({ page }) => signIn(page, EMAIL!))

  test('is in the menu, and its API answers the owner', async ({ page }) => {
    expect((await page.request.get('/api/admin/vouchers/campaigns')).status()).toBe(200)
    expect((await page.request.get('/api/admin/vouchers/batches')).status()).toBe(200)
    expect((await page.request.get('/api/admin/vouchers/audience?segment=all')).status()).toBe(200)
    expect((await page.request.get('/api/admin/vouchers/booklets')).status()).toBe(200)
    expect((await page.request.get('/api/admin/vouchers/analytics?range=all')).status()).toBe(200)
    await stubApi(page)
    await page.goto('/admin/vouchers')
    await expect(page.locator('a[href="/admin/vouchers"]').first()).toBeAttached()
    await expect(page.getByRole('heading', { name: 'Vouchers', exact: true })).toBeVisible()
  })

  test('creates a campaign with a live preview of the ticket', async ({ page }) => {
    const api = await stubApi(page)
    await page.goto('/admin/vouchers')
    await page.getByRole('button', { name: 'New campaign' }).click()
    const form = page.getByRole('form', { name: 'New campaign' })
    const preview = page.getByRole('complementary', { name: 'Live preview' })

    await form.getByRole('button', { name: 'Create campaign' }).click()
    await expect(form.getByText('Give the campaign a name of up to 80 characters.')).toBeVisible()
    await expect(form.getByLabel('Campaign name')).toBeFocused()

    await form.getByLabel('Campaign name').fill('Bucket deal')
    await form.getByLabel('Ticket title').fill('20% OFF BUCKETS')
    await form.getByLabel(/^Ticket subtitle/).fill('This week only')
    await expect(preview.getByText('20% OFF BUCKETS')).toBeVisible()
    await expect(preview.getByText('This week only')).toBeVisible()

    await form.getByText('% off a deal').click()
    await form.getByLabel('Percentage off (%)').fill('20')
    await form.getByLabel(/^Most it can take off/).fill('4.50')
    await form.getByLabel('Minimum spend (£)').fill('15')
    await form.getByRole('checkbox', { name: /Family Bucket/ }).check()
    await form.getByLabel('Works on').selectOption({ label: 'Collection only' })
    await expect(preview).toContainText('Min spend £15.00 · Selected deals only · Collection only')
    await expect(preview).toContainText('Up to £4.50')
    await shot(page, 'editor')

    await form.getByRole('button', { name: 'Create campaign' }).click()
    await expect(page.getByRole('heading', { name: 'Bucket deal' })).toBeVisible()
    await expect(page.getByText('20% off Family Bucket')).toBeVisible()
    expect(api.calls.find((c) => c.key === 'POST campaigns')?.body).toMatchObject({
      offer_type: 'deal_percent', discount_percent: 20, discount_pence: null, max_discount_pence: 450, min_order_pence: 1500, applicable_deal_ids: [DEALS[0].id], order_channel: 'pickup',
    })
  })

  test('aims every kind of offer at chosen deals and items, with Select All and Clear All', async ({ page }) => {
    const api = await stubApi(page)
    await page.goto('/admin/vouchers')
    const saved = () => api.calls.filter((c) => c.key === 'POST campaigns').at(-1)?.body
    const [bucket, platter] = DEALS.map((d) => d.id)
    const [fries, slaw, cola] = ITEMS.map((i) => i.id)
    const open = async (offer: string) => {
      await page.getByRole('button', { name: 'New campaign' }).click()
      const form = page.getByRole('form', { name: 'New campaign' })
      await form.getByLabel('Campaign name').fill(offer)
      await form.getByLabel('Ticket title').fill(offer)
      await form.getByRole('radio', { name: offer, exact: true }).check()
      return { form, deals: form.getByRole('group', { name: /deals/ }).last(), items: form.getByRole('group', { name: /items/ }).last() }
    }
    const save = async () => {
      await page.getByRole('button', { name: 'Create campaign' }).click()
      await expect(page.getByRole('button', { name: 'New campaign' })).toBeVisible()
    }

    // 20% off selected deals: choosing none is a mistake, not an offer for everything.
    let { form, deals, items } = await open('% off the order')
    await form.getByLabel('Percentage off (%)').fill('20')
    await expect(form.getByRole('searchbox')).toHaveCount(0)
    await form.getByRole('radio', { name: /Selected deals and items/ }).check()
    await page.getByRole('button', { name: 'Create campaign' }).click()
    await expect(form.getByText('Choose at least one deal or item')).toBeVisible()
    await deals.getByRole('button', { name: 'Select All' }).click()
    await expect(deals.getByText('2 deals chosen')).toBeVisible()
    await deals.getByRole('button', { name: 'Clear All' }).click()
    await expect(deals.getByText('0 deals chosen')).toBeVisible()
    await deals.getByRole('button', { name: 'Select All' }).click()
    await expect(page.getByRole('complementary', { name: 'Live preview' })).toContainText('Selected deals only')
    await shot(page, 'targeting')
    await save()
    expect(saved()).toMatchObject({ offer_type: 'percent_cart', applicable_deal_ids: [bucket, platter], applicable_item_ids: [], stackable: true, combines_with_codes: false })
    await expect(page.getByText('20% off Family Bucket or Single Platter')).toBeVisible()

    // £3 off selected items: a category, then Select All takes only what is shown.
    ;({ form, deals, items } = await open('£ off the order'))
    await form.getByLabel('Amount off (£)').fill('3')
    await form.getByRole('radio', { name: /Selected deals and items/ }).check()
    await items.getByLabel('Category').selectOption('sides')
    await items.getByRole('button', { name: 'Select all shown' }).click()
    await items.getByLabel('Category').selectOption('')
    await items.getByLabel('Search items').fill('col')
    await expect(items.getByRole('checkbox')).toHaveCount(2)
    await items.getByRole('button', { name: 'Clear all shown' }).click()
    await items.getByLabel('Search items').fill('')
    await expect(items.getByText('1 item chosen')).toBeVisible()
    await items.getByRole('checkbox', { name: /Cola/ }).check()
    await form.getByRole('checkbox', { name: /Combines with other vouchers/ }).uncheck()
    await save()
    expect(saved()).toMatchObject({ offer_type: 'fixed_cart', applicable_deal_ids: [], applicable_item_ids: [fries, cola], stackable: false })

    // £ off a deal can name a menu item too.
    ;({ form, deals, items } = await open('£ off a deal'))
    await form.getByLabel('Amount off (£)').fill('2')
    await deals.getByRole('checkbox', { name: /Single Platter/ }).check()
    await items.getByRole('checkbox', { name: /Coleslaw/ }).check()
    await save()
    expect(saved()).toMatchObject({ offer_type: 'deal_fixed', applicable_deal_ids: [platter], applicable_item_ids: [slaw] })

    // A choice of free items, needing none of the deals.
    ;({ form, deals, items } = await open('Free item'))
    await page.getByRole('button', { name: 'Create campaign' }).click()
    await expect(form.getByText('Choose at least one free item.')).toBeVisible()
    await items.getByRole('button', { name: 'Select All' }).click()
    await save()
    expect(saved()).toMatchObject({ offer_type: 'free_item', free_item_id: fries, applicable_item_ids: [fries, slaw, cola], applicable_deal_ids: [] })

    // Free delivery on selected deals, and back to everything when that is chosen again.
    ;({ form, deals, items } = await open('Free delivery'))
    await form.getByRole('radio', { name: /Selected deals and items/ }).check()
    await deals.getByRole('checkbox', { name: /Family Bucket/ }).check()
    await save()
    expect(saved()).toMatchObject({ offer_type: 'free_delivery', applicable_deal_ids: [bucket] })
    await expect(page.getByText('Free delivery with Family Bucket')).toBeVisible()
  })

  test('keeps one welcome offer, and swaps it', async ({ page }) => {
    const api = await stubApi(page, { campaigns: [campaign({ is_signup_offer: true, issued: 7 }), campaign({ id: uuid(2), name: 'Free Fries', customer_title: 'FREE FRIES', offer_type: 'free_item', free_item_id: ITEMS[0].id })] })
    await page.goto('/admin/vouchers')
    const banner = page.getByRole('region', { name: 'Signup welcome offer' })
    await expect(banner).toContainText('£5 OFF')
    await shot(page, 'campaigns')
    await banner.getByRole('combobox').selectOption({ label: 'Free Fries' })
    await banner.getByRole('button', { name: 'Save offer' }).click()
    await expect(banner).toContainText('FREE FRIES')
    await expect(page.getByRole('list', { name: 'Campaigns' }).getByText('Welcome offer', { exact: true })).toHaveCount(1)
    expect(api.calls.filter((c) => c.key === 'PUT campaigns/signup').map((c) => c.body)).toEqual([{ campaign_id: uuid(2) }])
  })

  test('deletes each kind only after saying what goes and what is archived', async ({ page }) => {
    const api = await stubApi(page, { booklets: [booklet()], preview: { archived: true, deleted_codes: 238, archived_codes: 12, deleted_batches: 1 } })
    await page.goto('/admin/vouchers')
    const remove = async (name: string, kind: string) => {
      await page.getByRole('button', { name: `Delete ${name}`, exact: true }).click()
      const dialog = page.getByRole('dialog')
      await expect(dialog).toContainText('archived')
      await shot(page, `delete-${kind}`)
      await dialog.getByRole('button', { name: `Delete ${kind}` }).click()
      await expect(dialog).toHaveCount(0)
      await expect(page.getByRole('button', { name: `Delete ${name}`, exact: true })).toHaveCount(0)
    }
    await page.getByRole('tab', { name: 'Booklets' }).click()
    await page.getByRole('button', { name: 'Delete Winter booklet' }).click()
    const dialog = page.getByRole('dialog', { name: 'Delete “Winter booklet”?' })
    await expect(dialog).toContainText('238 unused codes and 1 batch will be permanently removed')
    await expect(dialog).toContainText('12 codes used on past orders will be archived, not wiped')
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    expect(api.calls.some((c) => c.key.startsWith('DELETE'))).toBe(false)
    await remove('Winter booklet', 'booklet')
    await page.getByRole('tab', { name: 'Issue & Batches' }).click()
    await remove('Spring leaflets', 'batch')
    await page.getByRole('tab', { name: 'Code Inspector' }).click()
    await page.getByLabel('Find a voucher').fill('000000000018')
    await page.getByRole('button', { name: 'Look up' }).click()
    await remove('0000-0000-0018', 'voucher')
    await page.getByRole('tab', { name: 'Campaigns' }).click()
    await remove('Autumn £5', 'campaign')
    expect(api.calls.filter((c) => c.key.startsWith('DELETE')).map((c) => c.key)).toEqual([
      `DELETE booklets/${uuid(8)}`, `DELETE batches/${uuid(5)}`, 'DELETE 000000000018', `DELETE campaigns/${uuid(1)}`,
    ])
  })

  test('will not delete the live welcome offer', async ({ page }) => {
    await stubApi(page, { campaigns: [campaign({ is_signup_offer: true })], preview: { blocked: 'signup_offer' } })
    await page.goto('/admin/vouchers')
    await page.getByRole('button', { name: 'Delete Autumn £5' }).click()
    await expect(page.getByRole('dialog')).toContainText('Switch the offer off or choose another campaign')
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Delete campaign' })).toBeDisabled()
  })

  test('issues to a customer group and emails them to the end', async ({ page }) => {
    let id: unknown
    const api = await stubApi(page, {
      send: (n) => {
        id ??= api.batches[0].id
        const sent = [20, 28, 29, 29][n]
        const now = { ...api.batches[0], emails_sent: sent, emails_unsent: Math.max(0, 30 - sent - (n >= 2 ? 1 : 0)), emails_failed: n >= 2 ? 1 : 0 }
        api.batches[0] = now
        return { taken: [20, 8, 2, 0][n], sent: [20, 8, 1, 0][n], failed: n === 2 ? 1 : 0, dryRun: false, batch: now }
      },
    })
    await page.goto('/admin/vouchers')
    await page.getByRole('button', { name: 'Issue codes for Autumn £5' }).click()
    const wizard = page.getByRole('region', { name: 'Issue vouchers' })

    await wizard.getByText('A group of customers').click()
    await expect(wizard.getByText('310 customers in segment — 120 opted in for email')).toBeVisible()
    await wizard.getByText('Signed up without ordering').click()
    await expect(wizard.getByText('0 customers in segment')).toBeVisible()
    await wizard.getByRole('button', { name: 'Next' }).click()
    await expect(wizard.getByRole('alert')).toContainText('Nobody is in that group')
    await wizard.getByText('Lapsed 30+ days').click()
    await expect(wizard.getByText('42 customers in segment — 30 opted in for email')).toBeVisible()
    await shot(page, 'issue-who')
    await wizard.getByRole('button', { name: 'Next' }).click()

    await wizard.getByText('Add to wallet and email').click()
    await shot(page, 'issue-delivery')
    await wizard.getByRole('button', { name: 'Issue and email' }).click()
    const dialog = page.getByRole('dialog', { name: 'Issue and email now?' })
    await expect(dialog).toContainText('42 customers')
    await expect(dialog).toContainText('30 opted in and will be emailed')
    expect(api.calls.some((c) => c.key === 'POST batches')).toBe(false)
    await dialog.getByRole('button', { name: 'Issue and email' }).click()

    await expect(page.getByRole('alert').getByText('29 sent. 1 could not be sent. Use “Resume emails” to try them again.')).toBeVisible()
    await expect(page.getByText('Emails: 29 sent, 1 failed')).toBeVisible()
    await expect(page.getByRole('button', { name: /^Resume emails/ })).toBeEnabled()
    expect(api.calls.find((c) => c.key === 'POST batches')?.body).toMatchObject({ delivery: 'email', source: { type: 'campaign', id: uuid(1) }, target: { type: 'segment', segment: 'lapsed_30' } })
    // One pass: the first call starts it and the rest carry its marker.
    const sends = api.calls.filter((c) => c.key === `POST batches/${id}/send`).map((c) => c.body)
    expect(sends).toHaveLength(4)
    expect(sends[0]).toEqual({})
    expect(sends.slice(1).every((b) => typeof b.run === 'string')).toBe(true)
  })

  test('offers email only where somebody opted in, and wallets always', async ({ page }) => {
    const api = await stubApi(page)
    await page.goto('/admin/vouchers?tab=issue')
    const wizard = page.getByRole('region', { name: 'Issue vouchers' })
    const next = wizard.getByRole('button', { name: 'Next' })
    const email = wizard.getByRole('radio', { name: /Add to wallet and email/ })
    await wizard.getByLabel('Campaign', { exact: true }).selectOption({ index: 1 })
    await next.click()

    // Chosen for a group that has some, then changed to one that has none.
    await wizard.getByText('A group of customers').click()
    await next.click()
    await email.check()
    await wizard.getByRole('button', { name: 'Back' }).click()
    await wizard.getByText('VIP 5+ orders').click()
    await expect(wizard.getByText('9 customers in segment — 0 opted in for email')).toBeVisible()
    await next.click()
    await expect(email).toBeDisabled()
    await expect(email).not.toBeChecked()
    await expect(wizard.getByText('Nobody in this group has opted in to voucher emails.')).toBeVisible()
    await shot(page, 'issue-no-consent')
    await wizard.getByRole('button', { name: 'Issue vouchers' }).click()
    await page.getByRole('dialog', { name: 'Issue to this group?' }).getByRole('button', { name: 'Issue vouchers' }).click()
    await expect.poll(() => api.calls.find((c) => c.key === 'POST batches')?.body).toMatchObject({ delivery: 'wallet', target: { segment: 'vip_5' } })
    expect(api.calls.some((c) => c.key.endsWith('/send'))).toBe(false)
  })

  test('says so when this server cannot send email', async ({ page }) => {
    const stuck = batch({ issuance_mode: 'bulk_segment', emails_unsent: 3 })
    const api = await stubApi(page, { batches: [stuck], send: () => ({ taken: 3, sent: 0, failed: 0, dryRun: true, batch: stuck }) })
    await page.goto('/admin/vouchers?tab=issue')
    await page.getByRole('button', { name: /^Resume emails/ }).click()
    await expect(page.getByRole('alert').getByText(/Email is not set up on this server, so nothing was sent/)).toBeVisible()
    await expect(page.getByText('Emails: 3 unsent')).toBeVisible()
    expect(api.calls.filter((c) => c.key.endsWith('/send'))).toHaveLength(1)
  })

  test('emails one chosen customer unless told not to, and says what happened', async ({ page }) => {
    let refused = true
    const api = await stubApi(page, {
      send: () => {
        const done = api.batches[0].emails_unsent === 0
        const now = refused ? api.batches[0] : { ...api.batches[0], emails_sent: 1, emails_unsent: 0 }
        const first = api.calls.at(-1)?.body.run === undefined
        api.batches[0] = now
        return { taken: first && !done ? 1 : 0, sent: first && !done && !refused ? 1 : 0, failed: first && refused ? 1 : 0, dryRun: false, error: first && refused ? 'Domain not verified' : undefined, batch: now }
      },
    })
    await page.goto('/admin/vouchers?tab=issue')
    const wizard = page.getByRole('region', { name: 'Issue vouchers' })
    const next = wizard.getByRole('button', { name: 'Next' })
    await wizard.getByLabel('Campaign', { exact: true }).selectOption({ index: 1 })
    await next.click()
    await wizard.getByLabel('Find the customer').fill('07700 900123')
    await wizard.getByRole('button', { name: 'Search' }).click()
    await wizard.getByRole('button', { name: /Jane Smith/ }).click()
    await next.click()
    await expect(wizard.getByRole('radio', { name: /Add to wallet and email/ })).toBeChecked()
    await expect(wizard.getByText(/Sent straight away to jane/)).toBeVisible()
    await shot(page, 'issue-one-customer')
    await wizard.getByRole('button', { name: 'Issue and email' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Issue and email' }).click()
    await expect(page.getByRole('alert').filter({ hasText: 'The mail service said: Domain not verified' })).toBeVisible()
    expect(api.calls.find((c) => c.key === 'POST batches')?.body).toMatchObject({ delivery: 'email', target: { type: 'customer', userId: uuid(7) } })

    refused = false
    await page.getByRole('button', { name: /^Resume emails/ }).click()
    await expect(page.getByRole('paragraph').filter({ hasText: '1 email sent.' })).toBeVisible()
    await expect(page.getByRole('alert').filter({ hasText: 'Domain' })).toHaveCount(0)
  })

  test('creates a print batch, and issues to one customer', async ({ page }) => {
    const api = await stubApi(page, { customer: { email_unsubscribed: true } })
    await page.goto('/admin/vouchers?tab=issue')
    const wizard = page.getByRole('region', { name: 'Issue vouchers' })
    const next = wizard.getByRole('button', { name: 'Next' })
    await wizard.getByLabel('Campaign', { exact: true }).selectOption({ index: 1 })
    await next.click()
    await wizard.getByText('Print batch').click()
    await wizard.getByLabel('How many codes?').fill('5001')
    await next.click()
    await expect(wizard.getByRole('alert')).toContainText('5,000')
    await wizard.getByLabel('How many codes?').fill('250')
    await wizard.getByLabel('Uses per code').fill('3')
    await next.click()
    await wizard.getByLabel('Batch name').fill('Leaflets')
    await wizard.getByRole('button', { name: 'Create codes' }).click()
    await expect(page.getByRole('row', { name: /Leaflets/ })).toBeVisible()

    await wizard.getByLabel('Campaign', { exact: true }).selectOption({ index: 1 })
    await next.click()
    await wizard.getByText('One customer').click()
    await wizard.getByLabel('Find the customer').fill('07700 900123')
    await wizard.getByRole('button', { name: 'Search' }).click()
    await wizard.getByRole('button', { name: /Jane Smith/ }).click()
    await next.click()
    await expect(wizard.getByRole('radio', { name: /Add to wallet and email/ })).toBeDisabled()
    await expect(wizard.getByText('This customer has unsubscribed from voucher emails.')).toBeVisible()
    await wizard.getByRole('button', { name: 'Issue vouchers' }).click()
    await expect(page.getByRole('row', { name: /Jane Smith/ })).toBeVisible()

    const [print, one] = api.calls.filter((c) => c.key === 'POST batches').map((c) => c.body)
    expect(print).toMatchObject({ name: 'Leaflets', delivery: 'print', target: { type: 'print', quantity: 250, maxUses: 3 } })
    expect(one).toMatchObject({ delivery: 'wallet', target: { type: 'customer', userId: uuid(7) } })
    expect(one.id).not.toBe(print.id)
  })

  test('builds a booklet with print and email previews', async ({ page }) => {
    const api = await stubApi(page, { campaigns: [campaign(), FREE_DELIVERY] })
    await page.goto('/admin/vouchers')
    await page.getByRole('tab', { name: 'Booklets' }).click()
    await page.getByRole('button', { name: 'New booklet' }).click()
    const form = page.getByRole('form', { name: 'New booklet' })
    const preview = page.getByRole('complementary', { name: 'Live preview' })
    const slot = (n: number) => form.getByRole('group', { name: `Voucher ${n}` })

    await form.getByRole('button', { name: 'Create booklet' }).click()
    await expect(form.getByLabel('Title', { exact: true })).toBeFocused()
    await form.getByLabel('Title', { exact: true }).fill('Winter booklet')
    await form.getByLabel(/^Savings headline/).fill('WORTH £18')
    await slot(1).getByLabel('Campaign').selectOption({ index: 1 })
    await form.getByRole('button', { name: 'Create booklet' }).click()
    await expect(form.getByText('Choose a campaign for voucher 2.')).toBeVisible()
    await slot(2).getByLabel('Campaign').selectOption({ index: 2 })
    await slot(2).getByLabel('Lasts (days)').fill('14')

    await expect(preview.getByText('WORTH £18')).toBeVisible()
    await expect(preview.locator('.voucher-page-a5')).toHaveCount(1)
    await expect(preview.getByRole('img', { name: /^QR code/ })).toHaveCount(2)
    await shot(page, 'booklet-a5')
    // The preview is the A5 page in miniature, whatever the width of the screen.
    const box = (await preview.locator('.voucher-page').boundingBox())!
    expect(box.height / box.width).toBeCloseTo(210 / 148, 1)

    await preview.getByRole('tab', { name: 'A4 2-Up Print' }).click()
    await expect(preview.locator('.voucher-page-a4 .voucher-sheet')).toHaveCount(2)
    await shot(page, 'booklet-a4')
    await preview.getByRole('tab', { name: 'Customer Email' }).click()
    const email = preview.frameLocator('iframe')
    await expect(email.getByRole('link', { name: 'Apply Offer Now' })).toHaveCount(2)
    await expect(email.getByText('0000-0000-0018').first()).toBeVisible()
    await shot(page, 'booklet-email')

    // Order is what the customer sees, so moving a voucher moves its dates and label with it.
    await form.getByRole('button', { name: 'Move voucher 2 up' }).click()
    await expect(slot(1).getByLabel(/^Label/)).toHaveValue('NEXT WEEK')
    await form.getByRole('button', { name: 'Create booklet' }).click()
    await expect(page.getByRole('heading', { name: 'Winter booklet' })).toBeVisible()
    expect(api.calls.find((c) => c.key === 'POST booklets')?.body).toMatchObject({
      title: 'Winter booklet', headline_savings_text: 'WORTH £18', theme_key: 'brand_red',
      slots: [{ campaign_id: uuid(2), label: 'NEXT WEEK', start_offset_days: 7, duration_days: 14 }, { campaign_id: uuid(1), label: 'THIS WEEK', start_offset_days: 0, duration_days: 7 }],
    })
    await shot(page, 'booklets')
  })

  test('issues a booklet to print, and links the batch to its print page', async ({ page }) => {
    const api = await stubApi(page, { campaigns: [campaign(), FREE_DELIVERY], booklets: [booklet(), booklet({ id: uuid(9), title: 'Resting', is_active: false })] })
    await page.goto('/admin/vouchers?tab=issue')
    const wizard = page.getByRole('region', { name: 'Issue vouchers' })
    const next = wizard.getByRole('button', { name: 'Next' })
    await wizard.getByRole('radio', { name: /^Booklet/ }).check()
    await next.click()
    await expect(wizard.getByRole('alert')).toContainText('Choose a booklet.')
    await expect(wizard.getByLabel('Choose the booklet').getByRole('option', { name: /Resting/ })).toHaveCount(0)
    await wizard.getByLabel('Choose the booklet').selectOption({ index: 1 })
    await next.click()
    await wizard.getByText('Print batch').click()
    await wizard.getByLabel('How many booklets?').fill('2501')
    await next.click()
    await expect(wizard.getByRole('alert')).toContainText('2,500')
    await wizard.getByLabel('How many booklets?').fill('50')
    await next.click()
    await expect(wizard.getByText('Creates 100 codes in 50 booklets.')).toBeVisible()
    await expect(wizard.getByRole('list', { name: 'Voucher dates' }).getByRole('listitem')).toHaveCount(2)
    await expect(wizard.getByLabel('Last day')).toHaveCount(0)
    await shot(page, 'issue-booklet')
    await wizard.getByRole('button', { name: 'Create codes' }).click()
    await expect.poll(() => api.calls.find((c) => c.key === 'POST batches')?.body).toMatchObject({
      source: { type: 'booklet', id: uuid(8) }, target: { type: 'print', quantity: 50, maxUses: 1 }, delivery: 'print', validUntil: null,
    })
    await expect(page.getByRole('link', { name: 'Print Spring leaflets on A5 or A4' })).toHaveAttribute('href', `/admin/vouchers/print/${uuid(5)}`)
  })

  test('prints a batch on A5 or two to an A4 page', async ({ page }) => {
    await stubApi(page)
    await page.addInitScript(() => { window.print = () => { document.title = 'PRINTED' } })
    await page.goto(`/admin/vouchers/print/${uuid(5)}`)
    const paper = page.getByRole('group', { name: 'Paper' })
    const [a5, a4] = [paper.getByRole('button', { name: /^A5 Portrait/ }), paper.getByRole('button', { name: /^A4 Landscape/ })]
    await expect(a5).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('.voucher-page-a5')).toHaveCount(3)
    await expect(page.getByText('1 code is not printed')).toBeVisible()
    await expect(page.locator('.voucher-sheet').first()).toContainText('For Jane')

    // Real inline SVG, one per voucher, black on white.
    const codes = page.locator('.voucher-sheet svg[role="img"]')
    await expect(codes).toHaveCount(12)
    await expect(codes.first()).toHaveAttribute('aria-label', 'QR code for voucher 0000-0000-0018')
    expect((await codes.first().locator('path').getAttribute('d'))!.length).toBeGreaterThan(500)
    await shot(page, 'print-a5')

    // On paper: one page per sheet at true size, with nothing else and nothing cut off.
    const paperCheck = async (pages: number, width: number, height: number) => {
      const pdf = (await page.pdf({ preferCSSPageSize: true, printBackground: true })).toString('latin1')
      expect(pdf.match(/\/Type\s*\/Page\b/g)).toHaveLength(pages)
      const [, w, h] = pdf.match(/\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)/)!
      expect(Math.abs((Number(w) / 72) * 25.4 - width)).toBeLessThan(1)
      expect(Math.abs((Number(h) / 72) * 25.4 - height)).toBeLessThan(1)
      await page.emulateMedia({ media: 'print' })
      await expect(page.getByRole('button', { name: 'Print / Save PDF' })).toBeHidden()
      const sizes = await page.evaluate(() => {
        const mm = (el: Element) => (el.getBoundingClientRect().width / 96) * 25.4
        const inside = (el: Element, outer: Element) => {
          const [a, b] = [el.getBoundingClientRect(), outer.getBoundingClientRect()]
          return a.top >= b.top - 1 && a.bottom <= b.bottom + 1 && a.left >= b.left - 1 && a.right <= b.right + 1
        }
        const strips = [...document.querySelectorAll('.vs-strip')]
        return {
          sheet: mm(document.querySelector('.voucher-sheet')!), qr: mm(document.querySelector('.vs-qr svg path')!), band: getComputedStyle(document.querySelector('.vs-band')!).backgroundColor,
          logoBox: getComputedStyle(document.querySelector('.vs-logo')!).backgroundColor, logoDrawn: getComputedStyle(document.querySelector('.vs-logo rect')!).fill, logo: mm(document.querySelector('.vs-logo img')!),
          cutOff: strips.filter((s) => ![...s.querySelectorAll('.vs-offer, .vs-qr')].every((el) => inside(el, s))).length,
          feet: [...document.querySelectorAll('.vs-foot')].every((f) => inside(f, f.closest('.voucher-page')!)),
        }
      })
      expect(sizes.sheet).toBeCloseTo(148, 0)
      expect(sizes.qr).toBeCloseTo(26, 0)
      // Dark, as on the site, so the white half of the logo shows.
      expect(sizes.logo).toBeCloseTo(40, 0)
      expect(sizes).toMatchObject({ logoBox: 'rgb(17, 17, 17)', logoDrawn: 'rgb(17, 17, 17)', band: 'rgb(198, 0, 37)', cutOff: 0, feet: true })
      await page.emulateMedia({ media: null })
    }
    await paperCheck(3, 148, 210)

    await a4.click()
    await expect(a4).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('.voucher-page-a4')).toHaveCount(2)
    await expect(page.locator('.voucher-page-a4').first().locator('.voucher-sheet')).toHaveCount(2)
    await expect(page.locator('.voucher-page-a4').first().locator('.voucher-crop')).toHaveCount(2)
    await shot(page, 'print-a4')
    await paperCheck(2, 297, 210)

    await page.getByRole('button', { name: 'Print / Save PDF' }).click()
    await expect(page).toHaveTitle('PRINTED')
  })

  test('shows what vouchers cost and bring in, for the chosen period', async ({ page }) => {
    const api = await stubApi(page)
    await page.goto('/admin/vouchers')
    expect(api.calls.some((c) => c.key === 'GET analytics')).toBe(false)
    await page.getByRole('tab', { name: 'Analytics & ROI' }).click()
    const panel = page.getByRole('region', { name: 'Analytics and ROI' })
    await expect(panel).toContainText('£3,667.50')
    await expect(panel).toContainText('4.5× the discount given')
    await expect(panel).toContainText('12% of the codes issued have been used')
    await expect(panel).toContainText('+25%')
    await expect(panel.getByRole('table', { name: 'Performance by channel' }).getByRole('row')).toHaveCount(5)
    await expect(panel.getByRole('row', { name: /Winter booklet/ })).toContainText('£210.00')
    await shot(page, 'analytics')
    await panel.getByRole('button', { name: 'Last 7 days' }).click()
    await expect(panel).toContainText('No vouchers were issued or used in this period.')
  })

  test('revokes a whole batch only after a confirmation', async ({ page }) => {
    const api = await stubApi(page)
    await page.goto('/admin/vouchers?tab=issue')
    await expect(page.getByRole('link', { name: 'Export Spring leaflets as CSV' })).toHaveAttribute('href', `/api/admin/vouchers/batches/${uuid(5)}/export`)
    const revoke = page.getByRole('button', { name: 'Revoke Spring leaflets' })
    await revoke.click()
    const dialog = page.getByRole('dialog', { name: /Revoke “Spring leaflets”/ })
    await expect(dialog).toContainText('250 codes will stop working')
    await page.screenshot({ path: `e2e/__screenshots__/admin-vouchers-revoke-${test.info().project.name}.png` })
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(revoke).toBeFocused()
    expect(api.calls.some((c) => c.key.endsWith('/revoke'))).toBe(false)

    await revoke.click()
    await dialog.getByRole('button', { name: 'Revoke entire batch' }).click()
    await expect(page.getByText('All revoked')).toBeVisible()
    await expect(revoke).toHaveCount(0)
  })

  test('inspects a code and applies the quick overrides', async ({ page }) => {
    const api = await stubApi(page)
    await page.goto('/admin/vouchers')
    await page.getByRole('tab', { name: 'Code Inspector' }).click()
    await expect(page).toHaveURL(/tab=inspector/)
    await page.getByLabel('Find a voucher').fill('0000 0000 0018')
    await page.getByRole('button', { name: 'Look up' }).click()

    const card = page.getByRole('list', { name: 'Vouchers found' }).getByRole('listitem').first()
    await expect(card).toContainText('0000-0000-0018')
    await expect(card).toContainText('Jane Smith')
    await expect(card).toContainText('1 of 2 used')
    await expect(card).toContainText('#E470A1')
    await shot(page, 'inspector')

    await card.getByRole('button', { name: '+1 use' }).click()
    await expect(card).toContainText('1 of 3 used')
    await card.getByRole('button', { name: '+7 days' }).click()
    await card.getByRole('button', { name: 'Pause' }).click()
    await expect(card.getByText('Paused', { exact: true })).toBeVisible()
    await card.getByRole('button', { name: 'Resume' }).click()
    await expect(card.getByText('Active', { exact: true })).toBeVisible()
    await card.getByRole('button', { name: 'Revoke' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Revoke voucher' }).click()
    await expect(card.getByText('Revoked', { exact: true })).toBeVisible()
    await expect(card.getByRole('button', { name: '+7 days' })).toHaveCount(0)
    expect(api.calls.filter((c) => c.key === 'PATCH 000000000018').map((c) => c.body.action)).toEqual(['add_use', 'extend', 'pause', 'resume', 'revoke'])
  })
})

test('staff without the permission cannot open it', async ({ page }) => {
  test.skip(!PASSWORD, 'E2E_ADMIN_PASSWORD not set')
  await signIn(page, 'kitchen-e2e@chickentime.local')
  expect((await page.request.get('/api/admin/vouchers/batches')).status()).toBe(403)
  expect((await page.request.get('/api/admin/vouchers/analytics')).status()).toBe(403)
  await page.goto(`/admin/vouchers/print/${uuid(5)}`)
  await expect(page.getByText(/access denied|don.t have permission/i).first()).toBeVisible()
  await page.goto('/admin/vouchers')
  await expect(page.getByText(/access denied|don.t have permission/i).first()).toBeVisible()
})
