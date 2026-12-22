import { test, expect, type Page, type Route } from '@playwright/test'

/**
 * Voucher admin (/admin/vouchers): campaigns, issuing and emailing, batches, code inspector.
 *
 * The access checks hit the real routes. Everything else stubs them with the shapes they
 * really return, because issued vouchers cannot be deleted and would pile up in the local
 * database. The routes are covered by lib/vouchers/*.test.ts and the database functions by
 * supabase/tests/voucher_admin.sql.
 */

const EMAIL = process.env.E2E_ADMIN_EMAIL
const PASSWORD = process.env.E2E_ADMIN_PASSWORD
const DAY = 86_400_000
const at = (ms: number) => new Date(Date.now() + ms).toISOString()
const uuid = (n: number) => `${String(n).repeat(8)}-1111-4111-8111-111111111111`

type Body = Record<string, unknown>
const campaign = (over: Body = {}) => ({
  id: uuid(1), name: 'Autumn £5', customer_title: '£5 OFF', customer_subtitle: 'Thanks for being a regular', offer_type: 'fixed_cart', discount_pence: 500,
  discount_percent: null, max_discount_pence: null, min_order_pence: 2000, applicable_deal_ids: [], free_item_id: null, order_channel: 'pickup',
  valid_days_of_week: [0, 1, 2, 3, 4, 5, 6], valid_time_start: null, valid_time_end: null, first_order_only: false, stackable: false, default_max_uses: 1,
  is_active: true, is_signup_offer: false, created_at: at(-DAY), issued: 0, ...over,
})
const batch = (over: Body = {}) => ({
  id: uuid(5), batch_name: 'Spring leaflets', issuance_mode: 'anonymous_print', offer_name: 'Autumn £5', created_at: at(-DAY), issued: 250, redeemed: 12, revoked: 0,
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
const DEALS = [{ id: uuid(3), name: 'Family Bucket', price: 22.99, is_active: true }, { id: uuid(4), name: 'Single Platter', price: 20.99, is_active: true }]
const ITEMS = [{ id: uuid(6), name: 'Fries', category: 'sides', price: 2.5, is_available: true }]

/** A stand-in for /api/admin/vouchers that remembers what it was told. */
async function stubApi(page: Page, start: { campaigns?: Body[]; batches?: Body[]; vouchers?: Body[]; send?: (call: number) => Body } = {}) {
  const state = { campaigns: start.campaigns ?? [campaign()], batches: start.batches ?? [batch()], vouchers: start.vouchers ?? [voucher()], calls: [] as { key: string; body: Body }[] }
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
    if (key === 'POST audience') return reply({ customers: [{ ...(voucher().owner as Body), email_opt_in: false }] })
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
  await page.getByLabel(/email/i).first().fill(email)
  await page.getByLabel(/password/i).first().fill(PASSWORD!)
  await page.getByRole('button', { name: /sign in|log in/i }).first().click()
  await page.waitForURL((url) => !url.pathname.startsWith('/sign-in'), { timeout: 30_000 })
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
    await expect(preview).toContainText('Min spend £15.00 · Collection only')
    await expect(preview).toContainText('Up to £4.50')
    await shot(page, 'editor')

    await form.getByRole('button', { name: 'Create campaign' }).click()
    await expect(page.getByRole('heading', { name: 'Bucket deal' })).toBeVisible()
    await expect(page.getByText('20% off Family Bucket')).toBeVisible()
    expect(api.calls.find((c) => c.key === 'POST campaigns')?.body).toMatchObject({
      offer_type: 'deal_percent', discount_percent: 20, discount_pence: null, max_discount_pence: 450, min_order_pence: 1500, applicable_deal_ids: [DEALS[0].id], order_channel: 'pickup',
    })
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
    // Issued codes keep a campaign from being deleted.
    await expect(page.getByRole('button', { name: 'Delete Autumn £5' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Delete Free Fries' })).toBeVisible()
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

    await expect(page.getByText('1 could not be sent. Use “Resume emails” to try them again.')).toBeVisible()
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
    await wizard.getByLabel('Campaign').selectOption({ index: 1 })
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
    await expect(page.getByText(/Email is not set up on this server, so nothing was sent/)).toBeVisible()
    await expect(page.getByText('Emails: 3 unsent')).toBeVisible()
    expect(api.calls.filter((c) => c.key.endsWith('/send'))).toHaveLength(1)
  })

  test('creates a print batch, and issues to one customer', async ({ page }) => {
    const api = await stubApi(page)
    await page.goto('/admin/vouchers?tab=issue')
    const wizard = page.getByRole('region', { name: 'Issue vouchers' })
    const next = wizard.getByRole('button', { name: 'Next' })
    await wizard.getByLabel('Campaign').selectOption({ index: 1 })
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

    await wizard.getByLabel('Campaign').selectOption({ index: 1 })
    await next.click()
    await wizard.getByText('One customer').click()
    await wizard.getByLabel('Find the customer').fill('07700 900123')
    await wizard.getByRole('button', { name: 'Search' }).click()
    await wizard.getByRole('button', { name: /Jane Smith/ }).click()
    await next.click()
    await expect(wizard.getByRole('radio', { name: /Add to wallet and email/ })).toBeDisabled()
    await expect(wizard.getByText('This customer has not opted in to voucher emails.')).toBeVisible()
    await wizard.getByRole('button', { name: 'Issue vouchers' }).click()
    await expect(page.getByRole('row', { name: /Jane Smith/ })).toBeVisible()

    const [print, one] = api.calls.filter((c) => c.key === 'POST batches').map((c) => c.body)
    expect(print).toMatchObject({ name: 'Leaflets', delivery: 'print', target: { type: 'print', quantity: 250, maxUses: 3 } })
    expect(one).toMatchObject({ delivery: 'wallet', target: { type: 'customer', userId: uuid(7) } })
    expect(one.id).not.toBe(print.id)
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
  await page.goto('/admin/vouchers')
  await expect(page.getByText(/access denied|don.t have permission/i).first()).toBeVisible()
})
