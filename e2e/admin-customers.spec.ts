import { test, expect, type Page } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'
import { randomUUID } from 'node:crypto'

/**
 * Customers & Loyalty > Customers, through the real screen, API and local database. It makes its own staff and
 * customers and removes them. The audit log cannot be
 * deleted from by design, so each run leaves its CSV export entry in the local customer_admin_actions.
 *
 * Needs NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY for the local stack in the
 * environment (`npx supabase status -o env` has both); skips without them.
 */
const LOCAL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? ''
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY ?? ''
// It writes to the database, so only ever this machine's.
test.skip(!/^http:\/\/(127\.0\.0\.1|localhost):/.test(LOCAL) || !SERVICE, 'needs the local Supabase stack')
const db = createClient(LOCAL || 'http://127.0.0.1:1', SERVICE || 'none', { auth: { persistSession: false } })

// A missing control should fail here, not at the end of the test's time.
test.use({ actionTimeout: 15_000 })

const RUN = `e2e-cust-${randomUUID().slice(0, 8)}`
const PASSWORD = randomUUID()
const STAFF = {
  full: ['Customers', 'Loyalty', 'Vouchers', 'Receipts', 'Refunds'],
  basic: ['Customers'],
  none: ['Loyalty'],
}
type Who = keyof typeof STAFF | 'jo' | 'vip'
const emailOf = (who: Who) => `${RUN}-${who}@chickentime.local`
const ids = {} as Record<Who, string>
let campaignId = ''

async function must<T>(query: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<NonNullable<T>> {
  const { data, error } = await query
  if (error) throw new Error(error.message)
  return data as NonNullable<T>
}
const profile = (who: Who) => must(db.from('profiles').select('full_name, phone, internal_notes, is_suspended, loyalty_points, tier_is_manual').eq('id', ids[who]).single())

test.beforeAll(async () => {
  for (const who of ['full', 'basic', 'none', 'jo', 'vip'] as Who[]) {
    const { data, error } = await db.auth.admin.createUser({
      email: emailOf(who), password: PASSWORD, email_confirm: true, user_metadata: { full_name: `${RUN} ${who}`, phone: '07700 900321' },
    })
    if (error) throw error
    ids[who] = data.user.id
    if (who in STAFF) await must(db.from('staff_permissions').insert({ email: emailOf(who), role: 'manager', permissions: STAFF[who as keyof typeof STAFF], user_id: data.user.id }).select('id'))
  }
  await must(db.from('orders').insert(Array.from({ length: 5 }, (_, i) => ({
    stripe_session_id: `${RUN}-${i}`,
    user_id: ids.vip, status: 'delivered', order_type: 'delivery', customer_name: RUN, total_amount: 12.5, delivery_address: '1 Test Street', delivery_postcode: 'RH2 9AE',
  }))).select('id'))
  campaignId = (await must(db.from('voucher_campaigns').insert({
    name: `${RUN} campaign`, customer_title: '£2 OFF', offer_type: 'fixed_cart', discount_pence: 200,
  }).select('id').single())).id
})

test.afterAll(async () => {
  await must(db.from('orders').delete().eq('customer_name', RUN).select('id'))
  await must(db.from('vouchers').delete().eq('campaign_id', campaignId).select('id'))
  await must(db.from('voucher_batches').delete().eq('campaign_id', campaignId).select('id'))
  await must(db.from('voucher_campaigns').delete().eq('id', campaignId).select('id'))
  await must(db.from('staff_permissions').delete().like('email', `${RUN}-%`).select('id'))
  for (const id of Object.values(ids)) await db.auth.admin.deleteUser(id)
})

async function signIn(page: Page, who: Who, password = PASSWORD) {
  await page.goto('/sign-in')
  await page.waitForLoadState('load')
  await page.getByLabel(/email/i).first().fill(emailOf(who))
  await page.getByLabel(/password/i).first().fill(password)
  await page.getByRole('button', { name: /sign in|log in/i }).first().click()
  await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'), { timeout: 30_000 })
}
async function openDirectory(page: Page, who: Who) {
  await signIn(page, who)
  await page.goto('/admin/customers')
  await expect(page.getByRole('heading', { name: 'Customers', exact: true })).toBeVisible()
  await page.getByRole('searchbox', { name: 'Search customers' }).fill(RUN)
  await expect(page.getByText('5 customers', { exact: true })).toBeVisible()
}
const row = (page: Page, who: Who) => page.locator(`[data-customer="${ids[who]}"]`)
const panel = (page: Page) => page.getByRole('dialog', { name: new RegExp(RUN) })
async function openCustomer(page: Page, who: Who) {
  await row(page, who).click()
  await expect(panel(page).getByRole('tab', { name: 'Profile' })).toBeVisible()
}
const noOverflow = async (page: Page) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1)
  // The panel scrolls down, never sideways.
  expect(await page.evaluate(() => Math.max(0, ...[...document.querySelectorAll('dialog[open], dialog[open] *')].map((el) =>
    (el.matches('.sr-only, input, textarea, select') ? 0 : el.scrollWidth - el.clientWidth) * (getComputedStyle(el).display === 'inline' ? 0 : 1))))).toBeLessThanOrEqual(1)
}

test('staff without the permission are kept out of the page and the API', async ({ page }) => {
  await signIn(page, 'none')
  await page.goto('/admin/customers')
  await expect(page.getByRole('searchbox', { name: 'Search customers' })).toHaveCount(0)
  const base = '/api/admin/customers'
  expect((await page.request.post(base, { data: {} })).status()).toBe(403)
  expect((await page.request.post(`${base}/export`, { data: {} })).status()).toBe(403)
  expect((await page.request.get(`${base}/${ids.jo}`)).status()).toBe(403)
  expect((await page.request.patch(`${base}/${ids.jo}`, { data: { full_name: 'x' } })).status()).toBe(403)
})

test('the page permission alone does not reach points, tiers, vouchers or a staff account', async ({ page }) => {
  await openDirectory(page, 'basic')
  await openCustomer(page, 'jo')
  await panel(page).getByRole('tab', { name: 'Loyalty' }).click()
  await expect(panel(page).getByText(/need the Loyalty Points permission/)).toBeVisible()
  await expect(panel(page).getByRole('button', { name: 'Add points' })).toHaveCount(0)
  await panel(page).getByRole('tab', { name: 'Vouchers' }).click()
  await expect(panel(page).getByText(/need the Vouchers permission/)).toBeVisible()
  expect((await page.request.post(`/api/admin/customers/${ids.jo}/points`, { data: { delta: 5, reason: 'x' } })).status()).toBe(403)
  expect((await page.request.patch(`/api/admin/customers/${ids.jo}`, { data: { tier: 'auto' } })).status()).toBe(403)
  await page.keyboard.press('Escape')
  await openCustomer(page, 'full')
  await expect(panel(page).getByText(/Only an owner or admin can change a staff account/)).toBeVisible()
  await expect(panel(page).getByRole('button', { name: 'Suspend account' })).toBeDisabled()
  expect((await page.request.patch(`/api/admin/customers/${ids.full}`, { data: { full_name: 'x' } })).status()).toBe(403)
})

test('search, filters, totals and the CSV', async ({ page }) => {
  await openDirectory(page, 'full')
  await expect(row(page, 'vip')).toContainText('VIP regular')
  await expect(row(page, 'vip')).toContainText('£62.50')
  await noOverflow(page)

  await page.getByLabel('Orders', { exact: true }).selectOption('vip')
  await expect(row(page, 'jo')).toHaveCount(0)
  await expect(row(page, 'vip')).toBeVisible()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export CSV' }).click()
  const file = await download
  expect(file.suggestedFilename()).toMatch(/^customers-\d{4}-\d\d-\d\d\.csv$/)
  const lines = (await (await import('node:fs/promises')).readFile(await file.path(), 'utf8')).trim().split('\r\n')
  expect(lines).toHaveLength(2)
  expect(lines[1]).toContain('62.50')

  const { short_ref } = await must(db.from('orders').select('short_ref').eq('user_id', ids.vip).limit(1).single())
  await page.getByRole('searchbox', { name: 'Search customers' }).fill(`#${short_ref}`)
  await expect(row(page, 'vip')).toBeVisible()

  await openCustomer(page, 'vip')
  await panel(page).getByRole('tab', { name: 'Orders' }).click()
  await expect(panel(page).getByRole('link', { name: `Receipt for order ${short_ref}` })).toBeVisible()
  await noOverflow(page)
  await panel(page).getByRole('link', { name: `Refunds for order ${short_ref}` }).click()
  await expect(page.getByRole('searchbox', { name: 'Search orders' })).toHaveValue(short_ref)
  await expect(page.getByText(`#${short_ref}`).first()).toBeVisible()
  await page.goBack()
  await page.getByRole('searchbox', { name: 'Search customers' }).fill(`#${short_ref}`)
  await openCustomer(page, 'vip')
  await panel(page).getByRole('tab', { name: 'Orders' }).click()
  await panel(page).getByRole('link', { name: `Receipt for order ${short_ref}` }).click()
  await expect(page).toHaveURL(/\/admin\/receipts/)
  await expect(page.getByText(new RegExp(short_ref, 'i')).first()).toBeVisible()
})

test('details, notes, addresses, points, tier and vouchers are saved and recorded', async ({ page }) => {
  await openDirectory(page, 'full')
  await openCustomer(page, 'jo')
  const p = panel(page)

  await p.getByLabel('Phone number').fill('12')
  await p.getByRole('button', { name: 'Save details' }).click()
  await expect(p.getByRole('alert')).toContainText('valid UK phone')
  await p.getByLabel('Phone number').fill('07700 900555')
  await p.getByLabel('Staff notes').fill('Prefers a call')
  // Closing with something typed asks first, and Cancel keeps it.
  await p.getByRole('button', { name: 'Close customer' }).click()
  await page.getByRole('dialog', { name: 'Close without saving?' }).getByRole('button', { name: 'Cancel' }).click()
  await p.getByRole('button', { name: 'Save details' }).click()
  await expect(p.getByText('Details saved.')).toBeVisible()
  expect(await profile('jo')).toMatchObject({ phone: '07700 900555', internal_notes: 'Prefers a call' })

  await p.getByRole('button', { name: 'Add address' }).click()
  await p.getByLabel('Address line 1').fill('7 High Street')
  await p.getByLabel('Town or city').fill('Reigate')
  await p.getByLabel('Postcode').fill('rh29ae')
  await noOverflow(page)
  await p.getByRole('button', { name: 'Save address' }).click()
  await expect(p.getByText('7 High Street, Reigate, RH2 9AE', { exact: true })).toBeVisible()
  await p.getByRole('button', { name: /^Delete Home address/ }).click()
  await page.getByRole('dialog', { name: 'Delete this address?' }).getByRole('button', { name: 'Delete address' }).click()
  await expect(p.getByText('No saved addresses.')).toBeVisible()

  await p.getByRole('tab', { name: 'Loyalty' }).click()
  await p.getByLabel('Points', { exact: true }).fill('150')
  await p.getByLabel('Reason').fill('Goodwill')
  await p.getByRole('button', { name: 'Add points' }).click()
  await expect(p.getByText('Points added.', { exact: true })).toBeVisible()
  await expect(p.getByText('+150')).toBeVisible()
  const tier = p.getByLabel('Tier', { exact: true })
  await tier.selectOption({ index: await tier.locator('option').count() - 1 })
  await p.getByRole('button', { name: 'Save tier' }).click()
  await expect(p.getByText('Tier saved.')).toBeVisible()
  expect(await profile('jo')).toMatchObject({ loyalty_points: 150, tier_is_manual: true })
  await noOverflow(page)

  await p.getByRole('tab', { name: 'Vouchers' }).click()
  await p.getByLabel('Campaign').selectOption(campaignId)
  await p.getByRole('button', { name: 'Give voucher' }).click()
  await expect(p.getByText('Voucher added to their wallet.')).toBeVisible()
  await expect(p.getByRole('heading', { name: 'Available (1)' })).toBeVisible()
  await noOverflow(page)

  // With an email too. The send request is answered here, so no real email can go out.
  let batch: Record<string, unknown> = {}
  const answers = [{ taken: 1, sent: 1 }, { taken: 0, sent: 0 }]
  await page.route('**/api/admin/vouchers/batches/*/send', (route) => route.fulfill({
    json: { run: 'r1', failed: 0, dryRun: false, ...answers.shift(), batch: { ...batch, emails_unsent: 0, emails_sent: 1 } },
  }))
  await p.getByLabel('Campaign').selectOption(campaignId)
  await p.getByRole('checkbox', { name: /Email it to them too/ }).check()
  await p.getByRole('button', { name: 'Give and email voucher' }).click()
  const issued = page.waitForResponse((r) => r.url().endsWith('/api/admin/vouchers/batches') && r.request().method() === 'POST')
  await page.getByRole('dialog', { name: 'Give and email now?' }).getByRole('button', { name: 'Give and email' }).click()
  batch = (await (await issued).json()).batch
  await expect(p.getByText('Voucher added to their wallet and emailed.')).toBeVisible()
  await expect(p.getByRole('heading', { name: 'Available (2)' })).toBeVisible()
  expect(answers).toHaveLength(0)

  // An unsubscribed customer can have a voucher, but not an email.
  await must(db.from('customer_marketing_preferences').upsert({ user_id: ids.jo, marketing_email_opt_in: false, marketing_unsubscribed_at: new Date().toISOString(), marketing_opt_in_source: 'signup' }).select('user_id'))
  await page.keyboard.press('Escape')
  await expect(p).toHaveCount(0)
  await openCustomer(page, 'jo')
  await p.getByRole('tab', { name: 'Vouchers' }).click()
  await expect(p.getByRole('checkbox', { name: /Email it to them too/ })).toBeDisabled()

  await p.getByRole('tab', { name: 'Activity' }).click()
  for (const text of ['Staff notes changed', 'Address added: 7 High Street', 'Address deleted: 7 High Street', '150 points added. Reason: Goodwill', 'set by hand']) {
    await expect(p.getByText(text)).toBeVisible()
  }
  await expect(p.getByText(emailOf('full')).first()).toBeVisible()
  await noOverflow(page)
})

test('a suspended customer cannot order, signed in or as a guest, until reactivated', async ({ page, browser, baseURL }) => {
  await openDirectory(page, 'full')
  await openCustomer(page, 'jo')
  await panel(page).getByRole('button', { name: 'Suspend account' }).click()
  const ask = page.getByRole('dialog', { name: 'Suspend this account?' })
  await expect(ask.getByRole('button', { name: 'Suspend account' })).toBeDisabled()
  await ask.getByLabel('Reason').fill('Chargeback')
  await noOverflow(page)
  await ask.getByRole('button', { name: 'Suspend account' }).click()
  await expect(panel(page).getByText('Account suspended.')).toBeVisible()
  await expect(row(page, 'jo')).toContainText('Suspended')

  const visitor = await browser.newContext({ baseURL })
  const order = (customer_email: string) => visitor.request.post('/api/checkout', { data: { items: [], order_type: 'pickup', customer_email } })
  try {
    const refused = await order(emailOf('jo').toUpperCase())
    expect(refused.status()).toBe(403)
    expect((await refused.json()).error).toMatch(/call the shop/i)
    expect((await order('someone-else@example.test')).status()).not.toBe(403)
    const theirs = await visitor.newPage()
    await signIn(theirs, 'jo')
    expect((await order('someone-else@example.test')).status()).toBe(403)
    // Nor can they read or lift it with their own login. The browser's key is in the page's own requests.
    const api = createClient(LOCAL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? SERVICE, { auth: { persistSession: false } })
    if (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
      await api.auth.signInWithPassword({ email: emailOf('jo'), password: PASSWORD })
      expect((await api.from('profiles').select('is_suspended')).error?.code).toBe('42501')
      expect((await api.from('profiles').select('internal_notes')).error?.code).toBe('42501')
      expect((await api.from('profiles').update({ is_suspended: false }).eq('id', ids.jo)).error?.code).toBe('42501')
      expect((await api.from('profiles').select('full_name, phone, address').single()).error).toBeNull()
    }

    await panel(page).getByRole('button', { name: 'Reactivate account' }).click()
    await page.getByRole('dialog', { name: 'Reactivate this account?' }).getByRole('button', { name: 'Reactivate account' }).click()
    await expect(panel(page).getByText('Account active again.')).toBeVisible()
    expect((await order(emailOf('jo'))).status()).not.toBe(403)
  } finally {
    await visitor.close()
  }
})

test('the reset email lets the customer choose a new password', async ({ page, browser, baseURL }) => {
  await openDirectory(page, 'full')
  await openCustomer(page, 'vip')
  await panel(page).getByRole('button', { name: 'Send password reset' }).click()
  await page.getByRole('dialog', { name: 'Send a password reset?' }).getByRole('button', { name: 'Send email' }).click()
  await expect(panel(page).getByText(/Password reset email sent to/)).toBeVisible()

  // The local mail catcher (Mailpit) that Supabase sends through.
  const mail = LOCAL.replace(/:\d+$/, ':54324')
  let link = ''
  await expect.poll(async () => {
    const found = await (await fetch(`${mail}/api/v1/search?query=${encodeURIComponent(`to:${emailOf('vip')}`)}`)).json()
    if (!found.messages?.length) return ''
    const message = await (await fetch(`${mail}/api/v1/message/${found.messages[0].ID}`)).json()
    link = /href="([^"]+verify[^"]+)"/.exec(message.HTML)?.[1].replaceAll('&amp;', '&') ?? ''
    return link
  }).toContain('/verify')
  expect(new URL(link).searchParams.get('type')).toBe('recovery')

  // Follow it by hand: the local allow-list may not hold this test server's address.
  const res = await fetch(link, { redirect: 'manual' })
  const hash = new URL(res.headers.get('location') ?? '').hash
  expect(hash).toContain('type=recovery')
  const visitor = await browser.newContext({ baseURL })
  try {
    const theirs = await visitor.newPage()
    await theirs.goto(`/reset-password${hash}`)
    const next = randomUUID()
    await theirs.getByLabel('New password', { exact: true }).fill(next)
    expect(theirs.url()).not.toContain('access_token')
    await theirs.getByLabel('Confirm password').fill(next)
    await theirs.getByRole('button', { name: 'Update password' }).click()
    await theirs.waitForURL((u) => u.pathname === '/account')
    await visitor.clearCookies()
    await signIn(theirs, 'vip', next)
    // A used link says so.
    await theirs.goto('about:blank')
    await theirs.goto('/reset-password#error=access_denied&error_code=otp_expired')
    await expect(theirs.getByText(/invalid or has expired/)).toBeVisible()
  } finally {
    await visitor.close()
  }
})
