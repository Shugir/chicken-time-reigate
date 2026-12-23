import { test, expect, type Page } from '@playwright/test'

/**
 * Vouchers for the customer: the wallet, the scanned link, checkout, and the staff choice to
 * give a voucher back.
 *
 * The voucher routes are stubbed with the shapes they really return (their own logic is
 * covered by lib/vouchers/*.test.ts), so no campaign has to exist in the local database.
 */

const CODE = '000000000018'
const SHOWN = '0000-0000-0018'
const DAY = 86_400_000
const at = (ms: number) => new Date(Date.now() + ms).toISOString()

const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) })

const voucher = (over: Record<string, unknown> = {}) => ({
  id: 'v1', code: CODE, title: '£5 OFF', subtitle: 'Your welcome treat', offerType: 'fixed_cart', benefit: '£5 off', minOrderPence: 1500,
  channel: 'all', dealIds: [], usesRemaining: 1, maxUses: 1, validFrom: at(-DAY), expiresAt: at(20 * DAY), ...over,
})
const WALLET = {
  available: [
    voucher({ id: 'soon', title: 'Free Fries', offerType: 'free_item', expiresAt: at(DAY) }),
    voucher(),
    voucher({ id: 'deal', title: '£3 off Family Bucket', offerType: 'deal_fixed', dealIds: ['deal-1'], usesRemaining: 3, maxUses: 3 }),
  ],
  upcoming: [voucher({ id: 'later', title: '20% OFF', offerType: 'percent_cart', validFrom: at(9 * DAY) })],
  used: [voucher({ id: 'spent', title: 'Free Delivery', usesRemaining: 0 })],
  expired: [voucher({ id: 'old', title: '£2 OFF', expiresAt: at(-DAY) })],
  totalSavedPence: 1250,
}

async function expectNoOverflow(page: Page) {
  const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(extra, 'no horizontal page scroll').toBeLessThanOrEqual(1)
}
/** The vouchers kept for checkout, or null when there are none. */
const storedVouchers = (page: Page) => page.evaluate(() => JSON.parse(sessionStorage.getItem('checkoutVoucher') ?? 'null'))

test.describe('Voucher wallet', () => {
  // proxy.ts checks the session with the auth server, so this needs a real local account.
  // It is made through the real form, and closed again afterwards.
  test.beforeEach(async ({ page }) => {
    await page.route('**/api/vouchers/my', (route) => route.fulfill(json(WALLET)))
    const welcomed = page.waitForRequest('**/api/vouchers/welcome')
    await page.goto('/sign-up')
    await page.getByLabel('Full name').fill('Voucher Tester')
    await page.getByLabel('Phone number').fill('07700 900123')
    await page.getByLabel('Email address').fill(`e2e-voucher-${Date.now()}@example.com`)
    await page.getByLabel('Password', { exact: true }).fill('local-e2e-only')
    await page.getByLabel('Confirm password').fill('local-e2e-only')
    await page.getByRole('button', { name: /Create Account/ }).click()
    // Joining is what asks for the welcome voucher.
    expect((await welcomed).method()).toBe('POST')
  })
  test.afterEach(async ({ page }) => {
    expect((await page.request.post('/api/account/close')).ok()).toBe(true)
  })

  test('is linked from the account, and shows what is ready, used and expired', async ({ page }) => {
    await page.goto('/account')
    await page.getByRole('link', { name: 'Vouchers', exact: true }).filter({ visible: true }).click()
    await page.waitForURL('**/account/vouchers')

    await expect(page.getByText('£12.50')).toBeVisible()
    await expect(page.getByRole('tab', { name: 'Available (3)' })).toHaveAttribute('aria-selected', 'true')
    const cards = page.getByRole('tabpanel').getByRole('listitem')
    await expect(cards).toHaveCount(4)
    // Upcoming comes last, says when it unlocks and cannot be used yet.
    await expect(cards.last()).toContainText(/Unlocks/)
    await expect(cards.last().getByRole('button', { name: /Apply/ })).toHaveCount(0)
    await expect(cards.nth(2)).toContainText('3 uses left')
    await expectNoOverflow(page)
    await page.screenshot({ path: `e2e/__screenshots__/vouchers-wallet-${page.viewportSize()!.width}.png`, fullPage: true })

    await page.getByRole('tab', { name: 'Used (1)' }).click()
    await expect(cards).toHaveCount(1)
    await expect(cards).toContainText('Free Delivery')
    await page.getByRole('tab', { name: 'Expired (1)' }).click()
    await expect(cards).toContainText('£2 OFF')
    await expect(cards.getByRole('button')).toHaveCount(0)
  })

  test('claims a paper voucher, catching a typo before it is sent', async ({ page }) => {
    const sent: unknown[] = []
    await page.route('**/api/vouchers/claim', async (route) => {
      sent.push(route.request().postDataJSON())
      await route.fulfill(sent.length === 1
        ? json({ valid: false, reason: 'wrong_account', error: 'This voucher belongs to another account.' }, 422)
        : json({ claimed: true, code: CODE }))
    })
    await page.goto('/account/vouchers')
    const input = page.getByLabel('Claim a paper voucher')

    await input.pressSequentially('000000000019')
    await expect(input).toHaveValue('0000-0000-0019')
    await page.getByRole('button', { name: 'Claim voucher' }).click()
    await expect(page.locator('#claim-error')).toContainText('does not look right')
    expect(sent).toEqual([])

    await input.fill(CODE)
    await page.getByRole('button', { name: 'Claim voucher' }).click()
    await expect(page.locator('#claim-error')).toHaveText('This voucher belongs to another account.')

    await page.getByRole('button', { name: 'Claim voucher' }).click()
    await expect(page.getByText('Voucher saved to your account.')).toBeVisible()
    await expect(input).toHaveValue('')
    expect(sent).toEqual([{ code: SHOWN }, { code: SHOWN }])
  })

  test('Apply & Order carries the voucher to the menu, or to its deal', async ({ page }) => {
    await page.goto('/account/vouchers')
    await page.getByRole('listitem').filter({ hasText: 'Your welcome treat' }).filter({ hasText: '£5 OFF' }).getByRole('button', { name: /Apply/ }).click()
    await page.waitForURL('**/order')
    expect(await storedVouchers(page)).toEqual([{ code: CODE, source: 'dashboard_click' }])

    await page.goto('/account/vouchers')
    await page.getByRole('listitem').filter({ hasText: 'Family Bucket' }).getByRole('button', { name: /Apply/ }).click()
    await page.waitForURL('**/deals/deal-1')
  })
})

test.describe('Scanned voucher link', () => {
  test('is kept for checkout, confirmed, and taken out of the address bar', async ({ page }) => {
    await page.goto(`/?utm_source=flyer&voucher=${SHOWN}`)
    await expect(page.getByText(`Voucher ${SHOWN} loaded`, { exact: false })).toBeVisible()
    await expect(page).toHaveURL(/\/\?utm_source=flyer$/)
    expect(await storedVouchers(page)).toEqual([{ code: CODE, source: 'qr_scan' }])
  })

  test('works on any storefront page, and says so when the code is wrong', async ({ page }) => {
    await page.goto('/order?voucher=123')
    await expect(page.getByText('That voucher link does not look right', { exact: false })).toBeVisible()
    expect(await storedVouchers(page)).toBeNull()
  })
})

const QUOTE = { valid: true, code: CODE, title: '£5 OFF', subtitle: null, expiresAt: at(DAY), discountPence: 500, appliesTo: 'food' }

/** A £20 basket, an open shop, and whatever the test wants the check of each voucher to say. */
async function openCheckout(page: Page, validate: (body: Record<string, unknown>, code: string) => { body: unknown }) {
  const checks: Record<string, unknown>[] = []
  await page.route('**/api/vouchers/validate', async (route) => {
    const body = route.request().postDataJSON() as Record<string, unknown>
    checks.push(body)
    const asked = (body.vouchers as { code: string }[]).map(({ code }) => code)
    await route.fulfill(json({ vouchers: asked.map((code) => ({ ...(validate(body, code).body as object), code })) }))
  })
  await page.route('**/api/delivery-zones**', (route) =>
    route.fulfill(json({ zone: { id: 'z1', postcode_prefix: 'RH', delivery_fee: 3, min_order_amount: 0, free_delivery_threshold: null, is_active: true } })))
  await page.route('**/api/store-settings', (route) => route.fulfill(json({ is_open: true, isCurrentlyOpen: true })))
  await page.route('**/api/auto-apply', (route) => route.fulfill(json({ promo: null })))
  await page.route('**/api/deals/quote', (route) => route.fulfill(json({ applied: [], totalDiscount: 0 })))
  await page.addInitScript(() => sessionStorage.setItem('pendingCart', JSON.stringify([
    { menu_item_id: 'item-1', name: 'Chicken Meal', price: 10, quantity: 2, totalPrice: 20, extras: [], removals: [] },
  ])))
  await page.goto('/checkout')
  return checks
}
async function typeVoucher(page: Page, code = CODE) {
  const input = page.getByLabel('12-digit voucher code')
  await input.pressSequentially(code)
  await expect(input).toHaveValue(code.replace(/(\d{4})(?=\d)/g, '$1-'))
  await page.locator('section', { has: page.locator('#voucher-heading') }).getByRole('button', { name: 'Apply', exact: true }).click()
}
const problem = (page: Page, code = CODE) => page.locator(`[data-voucher-error="${code}"]`)
const refusal = (reason: string, error: string, extra = {}) => ({ body: { valid: false, reason, error, ...extra } })

test.describe('Voucher at checkout', () => {
  test('applies a typed code, shows the saving and sends it with the order', async ({ page }) => {
    await openCheckout(page, () => ({ body: QUOTE }))
    await page.getByRole('radio', { name: 'Collection' }).click()
    await typeVoucher(page)

    await expect(page.getByText('£5 OFF applied')).toBeVisible()
    await expect(page.getByText('Voucher: £5 OFF')).toBeVisible()
    await expect(page.getByText('−£5.00')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Pay £15.00' })).toBeVisible()
    await expectNoOverflow(page)
    await page.screenshot({ path: `e2e/__screenshots__/vouchers-checkout-${page.viewportSize()!.width}.png`, fullPage: true })

    // A phone number is what identifies a first order, so ask for it by name.
    await page.getByRole('button', { name: 'Add phone number' }).click()
    await expect(page.locator('#customer-phone')).toBeFocused()
    await page.locator('#customer-phone').fill('07700 900123')
    await expect(page.getByRole('button', { name: 'Add phone number' })).toHaveCount(0)
    await page.getByLabel(/name/i).first().fill('Jane Smith')
    await page.getByRole('checkbox', { name: /checked my details/ }).check()

    // Someone else spends it between the preview and paying.
    let order: Record<string, unknown> = {}
    await page.route('**/api/checkout', async (route) => {
      order = route.request().postDataJSON()
      await route.fulfill(json({ valid: false, voucher_code: CODE, reason: 'used_up', error: 'This voucher has already been used.' }, 422))
    })
    await expect(page.getByText('Checking your voucher')).toHaveCount(0)
    await expect(async () => {
      await page.getByRole('button', { name: /^Pay/ }).click()
      expect(order).toMatchObject({ vouchers: [{ code: CODE, source: 'manual' }], order_type: 'pickup' })
    }).toPass({ timeout: 10_000 })
    await expect(problem(page)).toHaveText('This voucher has already been used.')
    await expect(page.getByRole('button', { name: 'Pay £20.00' })).toBeVisible()
  })

  test('a scanned code is checked on arrival, and can be removed', async ({ page }) => {
    await page.goto(`/?voucher=${CODE}`)
    await expect.poll(() => storedVouchers(page)).not.toBeNull()
    await openCheckout(page, () => ({ body: QUOTE }))
    await expect(page.getByText('£5 OFF applied')).toBeVisible()
    await page.getByRole('button', { name: 'Remove voucher' }).click()
    await expect(page.getByText('Voucher: £5 OFF')).toHaveCount(0)
    expect(await storedVouchers(page)).toBeNull()
  })

  test('says exactly how much more to spend', async ({ page }) => {
    await openCheckout(page, () => refusal('min_spend', 'Add £3.50 more to unlock £5 off.', { shortfallPence: 350, benefit: '£5 off' }))
    await typeVoucher(page)
    await expect(problem(page)).toHaveText('Add £3.50 more to unlock £5 off.')
    await expect(page.getByRole('link', { name: 'Add more items' })).toHaveAttribute('href', '/order')
    await expect(page.getByText('Voucher: £5 OFF')).toHaveCount(0)
  })

  test('stacks vouchers, shows what each saves, and removes them one at a time', async ({ page }) => {
    const [ALSO, THIRD] = ['000000000026', '000000000034']
    const quotes: Record<string, object> = {
      [CODE]: QUOTE,
      [ALSO]: { ...QUOTE, title: '10% OFF', discountPence: 150 },
      [THIRD]: { ...QUOTE, title: 'Free delivery', discountPence: 300, appliesTo: 'delivery' },
    }
    const checks = await openCheckout(page, (_body, code) => ({ body: quotes[code] }))
    await page.locator('#postcode').fill('RH2 9AE')
    await page.getByRole('button', { name: /check|find|look/i }).first().click()
    for (const code of [CODE, ALSO, THIRD]) await typeVoucher(page, code)

    const list = page.getByRole('list', { name: 'Vouchers on this order' })
    await expect(list.getByRole('listitem')).toHaveCount(3)
    await expect(list).toContainText('10% OFF applied')
    await expect(list).toContainText('saves £1.50')
    for (const [title, saving] of [['£5 OFF', '−£5.00'], ['10% OFF', '−£1.50'], ['Free delivery', '−£3.00']]) {
      await expect(page.getByText(`Voucher: ${title}`).locator('..')).toContainText(saving)
    }
    // £20 of food and £3 delivery.
    await expect(page.getByRole('button', { name: 'Pay £13.50' })).toBeVisible()
    // Three is the most, so there is nowhere to type a fourth.
    await expect(page.getByLabel('12-digit voucher code')).toHaveCount(0)
    await expect(page.getByText('You can use up to 3 vouchers on one order.')).toBeVisible()
    await expectNoOverflow(page)
    await page.screenshot({ path: `e2e/__screenshots__/vouchers-stacked-${page.viewportSize()!.width}.png`, fullPage: true })

    await page.getByRole('button', { name: 'Remove voucher 10% OFF' }).click()
    await expect(page.getByRole('button', { name: 'Pay £15.00' })).toBeVisible()
    await expect(page.getByText('Voucher: 10% OFF')).toHaveCount(0)
    await expect(page.getByLabel('12-digit voucher code')).toBeVisible()
    expect((await storedVouchers(page)).map((v: { code: string }) => v.code)).toEqual([CODE, THIRD])
    await expect.poll(() => (checks.at(-1)!.vouchers as { code: string }[]).map((v) => v.code)).toEqual([CODE, THIRD])
  })

  test('explains a voucher that has to be the only one, and swaps to it in one tap', async ({ page }) => {
    const ALONE = '000000000026'
    await openCheckout(page, (body, code) => (code === ALONE && (body.vouchers as unknown[]).length > 1
      ? refusal('not_stackable', 'This voucher cannot be combined with the other vouchers on this order.', { conflictsWith: 'voucher' })
      : { body: code === ALONE ? { ...QUOTE, title: '£8 OFF', discountPence: 800 } : QUOTE }))
    await page.getByRole('radio', { name: 'Collection' }).click()
    await typeVoucher(page)
    await typeVoucher(page, ALONE)
    await expect(problem(page, ALONE)).toHaveText('This voucher cannot be combined with the other vouchers on this order.')
    await expect(page.getByText('£5 OFF applied')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Pay £15.00' })).toBeVisible()
    await page.getByRole('button', { name: 'Use this one instead' }).click()
    await expect(page.getByText('£8 OFF applied')).toBeVisible()
    await expect(page.getByText('£5 OFF applied')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Pay £12.00' })).toBeVisible()
  })

  test('names the items an offer is for, with a link to add each', async ({ page }) => {
    await openCheckout(page, () => refusal('missing_choice', 'Add Family Bucket or Fries to use this voucher.', {
      deals: [{ id: 'deal-1', name: 'Family Bucket' }], items: [{ id: 'item-9', name: 'Fries' }],
    }))
    await typeVoucher(page)
    await expect(page.getByRole('link', { name: 'View Family Bucket' })).toHaveAttribute('href', '/deals/deal-1')
    await expect(page.getByRole('link', { name: 'Add Fries' })).toHaveAttribute('href', '/order/customize/item-9')
  })

  test('switches to collection in one tap and applies', async ({ page }) => {
    const checks = await openCheckout(page, (body) => body.order_type === 'pickup'
      ? { body: QUOTE }
      : refusal('wrong_channel', 'This voucher is for collection (pickup) orders only.', { requires: 'pickup' }))
    await typeVoucher(page)
    await page.getByRole('button', { name: 'Switch to Collection' }).click()
    await expect(page.getByRole('radio', { name: 'Collection' })).toBeChecked()
    await expect(page.getByText('£5 OFF applied')).toBeVisible()
    expect(checks.map((c) => c.order_type)).toEqual(['delivery', 'pickup'])
  })

  test('links to the missing deal and shows the off-peak window', async ({ page }) => {
    let answer = refusal('missing_deal', 'Add Family Bucket to use this voucher.', { deals: [{ id: 'deal-1', name: 'Family Bucket' }] })
    await openCheckout(page, () => answer)
    await typeVoucher(page)
    await expect(page.getByRole('link', { name: 'View Family Bucket' })).toHaveAttribute('href', '/deals/deal-1')
    answer = refusal('outside_window', 'This voucher is valid Mon, Tue, 12:00–17:00 (UK time).', { days: [1, 2], startTime: '12:00', endTime: '17:00' })
    await typeVoucher(page)
    await expect(problem(page)).toContainText('12:00–17:00 (UK time)')
    await expect(page.getByRole('button', { name: 'Choose a later time' })).toBeVisible()
  })

  test('does not spend attempts re-checking an unknown code', async ({ page }) => {
    const checks = await openCheckout(page, () => refusal('not_found', 'We could not find that voucher.'))
    await typeVoucher(page)
    await expect(problem(page)).toHaveText('We could not find that voucher.')
    await page.getByRole('radio', { name: 'Collection' }).click()
    await page.waitForTimeout(1000)
    expect(checks).toHaveLength(1)
  })

  test('My Vouchers lists what works first, and why the rest do not', async ({ page, context }) => {
    const session = {
      access_token: 'test-token', refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: 'user-1', email: 'jane@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} },
    }
    await context.addCookies([{ name: 'sb-127-auth-token', value: `base64-${Buffer.from(JSON.stringify(session)).toString('base64url')}`, url: 'http://localhost:3210' }])
    await page.route('**/auth/v1/**', (route) => route.fulfill(json(session)))
    await page.route('**/api/account/addresses', (route) => route.fulfill(json({ contact: { full_name: null, phone: null, email: null }, addresses: [] })))
    await page.route('**/api/vouchers/my', (route) => route.fulfill(json(WALLET)))
    await page.route('**/api/vouchers/eligible', (route) => route.fulfill(json({ vouchers: [
      { code: CODE, title: '£5 OFF', benefit: '£5 off', expiresAt: at(DAY), eligible: true, discountPence: 500 },
      { code: '000000000026', title: '£10 OFF', benefit: '£10 off', expiresAt: at(DAY), eligible: false, error: 'Add £15.00 more to unlock £10 off.' },
    ] })))
    await openCheckout(page, () => ({ body: QUOTE }))

    await page.getByRole('button', { name: 'My Vouchers (3)' }).click()
    const dialog = page.getByRole('dialog', { name: 'My vouchers' })
    const rows = dialog.getByRole('listitem')
    await expect(rows.nth(0)).toContainText('Saves £5.00 on this order')
    await expect(rows.nth(1)).toContainText('Add £15.00 more to unlock £10 off.')
    await expect(rows.nth(1).getByRole('button')).toHaveCount(0)
    await expectNoOverflow(page)
    await page.screenshot({ path: `e2e/__screenshots__/vouchers-picker-${page.viewportSize()!.width}.png` })

    await rows.nth(0).getByRole('button', { name: 'Use £5 OFF' }).click()
    await expect(dialog).toHaveCount(0)
    await expect(page.getByText('£5 OFF applied')).toBeVisible()
    expect((await storedVouchers(page))[0].source).toBe('dashboard_click')
  })
})

test.describe('Giving a voucher back', () => {
  const EMAIL = process.env.E2E_ADMIN_EMAIL
  const PASSWORD = process.env.E2E_ADMIN_PASSWORD
  test.skip(!EMAIL || !PASSWORD, 'needs E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD')

  const order = (over: Record<string, unknown>) => ({
    id: 'aaaaaaaa-1111-2222-3333-444444444444', status: 'pending_approval', total_amount: 15, created_at: at(-180_000), customer_name: 'Jane Smith',
    customer_phone: null, delivery_address: '12 Bell Street', delivery_postcode: 'RH2 9AE', customer_notes: null, order_type: 'delivery', scheduled_for: null,
    order_items: [{ id: 'i1', item_name: 'Chicken Meal', quantity: 1, unit_price: 20, extras: [], removals: [], notes: null }], ...over,
  })

  test.beforeEach(async ({ page }) => {
    await page.goto('/sign-in')
    await page.getByLabel(/email/i).first().fill(EMAIL!)
    await page.getByLabel(/password/i).first().fill(PASSWORD!)
    await page.getByRole('button', { name: /sign in/i }).first().click()
    await page.waitForURL((url) => !url.pathname.startsWith('/sign-in'), { timeout: 20_000 })
    await page.route('**/realtime/v1/**', (route) => route.abort())
  })

  test('kitchen reject asks only when the order used a voucher', async ({ page }) => {
    const sent: unknown[] = []
    let hasVoucher = true
    await page.route('**/api/kitchen/settings', (route) => route.fulfill(json({ auto_accept_orders: false })))
    await page.route('**/api/kitchen/orders', (route) => route.fulfill(json([order({ has_voucher: hasVoucher })])))
    await page.route('**/api/kitchen/orders/*/reject', async (route) => {
      sent.push(route.request().postDataJSON())
      await route.fulfill(json({ success: true }))
    })
    await page.goto('/kitchen')
    const reject = page.getByRole('button', { name: /Reject & release/ })
    const dialog = page.getByRole('dialog', { name: 'Reject order?' })

    await reject.click()
    await expect(dialog.getByRole('checkbox', { name: /Give the voucher back/ })).toBeChecked()
    await dialog.getByRole('button', { name: 'Keep' }).click()
    expect(sent).toEqual([])

    await reject.click()
    await dialog.getByRole('button', { name: 'Reject order' }).click()
    await expect.poll(() => sent).toEqual([{ reinstate_voucher: true }])
    await reject.click()
    await dialog.getByRole('checkbox').uncheck()
    await dialog.getByRole('button', { name: 'Reject order' }).click()
    await expect.poll(() => sent).toEqual([{ reinstate_voucher: true }, { reinstate_voucher: false }])

    hasVoucher = false
    await page.reload()
    await reject.click()
    await expect.poll(() => sent.at(-1)).toEqual({})
    await expect(dialog).toHaveCount(0)
  })

  test('dispatch cancel offers it for a returned order with a voucher', async ({ page }) => {
    const sent: unknown[] = []
    await page.route('**/api/admin/dispatch', async (route) => {
      if (route.request().method() === 'PATCH') {
        sent.push(route.request().postDataJSON())
        return route.fulfill(json({ success: true }))
      }
      return route.fulfill(json({
        unassigned: [], drivers: [], pickup_ready: [],
        returned: [order({ status: 'ready', delivery_status: 'returned', return_reason: 'Refused', has_voucher: true })],
      }))
    })
    await page.goto('/admin/dispatch')
    const inbox = page.getByRole('tab', { name: /^Inbox/ })
    await page.getByText('Returned', { exact: true }).first().or(inbox).first().waitFor()
    if (await inbox.isVisible()) await inbox.click()
    await page.getByRole('button', { name: /cancel/i }).first().click()
    const box = page.getByRole('checkbox', { name: /Give the voucher back/ })
    await expect(box).toBeChecked()
    await box.uncheck()
    await page.getByRole('button', { name: 'Cancel Order' }).last().click()
    await expect.poll(() => sent).toEqual([{ order_id: order({}).id, action: 'cancel', reinstate_voucher: false }])
  })
})
