import { test, expect, type BrowserContext, type Page } from '@playwright/test'

/**
 * The address book end to end: save addresses on /account, then watch /checkout fill
 * itself in and switch between them - at every configured viewport.
 *
 * The customer and the API are stubbed at the boundary (session, addresses, delivery
 * zones) so the spec tests the screens without a seeded account or a running shop. A
 * guest spec at the bottom proves nothing leaks in for a signed-out visitor.
 */

const ADDRESSES = [
  {
    id: 'addr-home', label: 'Home', recipient_name: 'Jane Smith', phone: '07700 900000',
    address_line1: '12 Bell Street', address_line2: null, city: 'Reigate', county: 'Surrey',
    postcode: 'RH2 9AE', delivery_notes: 'Leave at the door', is_default: true,
    updated_at: '2026-11-30T09:00:00Z',
  },
  {
    id: 'addr-work', label: 'Work', recipient_name: null, phone: null,
    address_line1: '9 High Street', address_line2: null, city: 'Redhill', county: 'Surrey',
    postcode: 'RH1 1AA', delivery_notes: null, is_default: false,
    updated_at: '2026-11-30T08:00:00Z',
  },
]

const CONTACT = { full_name: 'Jane Smith', phone: '07700 900000', email: 'jane@example.com' }

/** A cart to check out, so the page has something to price. */
const seededItems = [
  { menu_item_id: 'item-1', name: 'Chicken Meal', price: 6.98, quantity: 1, totalPrice: 6.98, extras: [], removals: [] },
]

/** A signed-in visitor, with the app's own auth client deciding it from the session. */
async function signedIn(page: Page, context: BrowserContext) {
  // createBrowserClient keeps the session in a cookie, base64url-encoded behind a
  // `base64-` prefix (not localStorage): that is what its own storage layer reads.
  const session = {
    access_token: 'test-token',
    refresh_token: 'r',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: { id: 'user-1', email: 'jane@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} },
  }
  await context.addCookies([{
    name: 'sb-127-auth-token',
    value: `base64-${Buffer.from(JSON.stringify(session), 'utf8').toString('base64url')}`,
    url: 'http://localhost:3210',
  }])
  await page.route('**/auth/v1/**', async (route) => {
    const url = route.request().url()
    const body = url.endsWith('/user')
      ? session.user
      : url.includes('/token')
        ? session
        : {}
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
  })
}

async function serveAddresses(page: Page, addresses = ADDRESSES) {
  await page.route('**/api/account/addresses**', async (route) => {
    const method = route.request().method()
    if (method === 'GET') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ contact: CONTACT, addresses }) })
      return
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, address: addresses[0] }) })
  })
}

/** Both postcodes are deliverable, so the fee badge can resolve without a live shop. */
async function deliverHere(page: Page) {
  await page.route('**/api/delivery-zones**', (route) =>
    route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ zone: { id: 'z1', postcode_prefix: 'RH', delivery_fee: 3.5, min_order_amount: 0, free_delivery_threshold: null, is_active: true } }),
    }))
  await page.route('**/api/store-settings', async (route) => {
    const body = (await route.fetch().then((r) => r.json()).catch(() => ({}))) as Record<string, unknown>
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...body, is_open: true, isCurrentlyOpen: true }) })
  })
}

async function seedCart(page: Page) {
  await page.goto('/order')
  await page.evaluate((items) => sessionStorage.setItem('pendingCart', JSON.stringify(items)), seededItems)
}

async function expectNoOverflow(page: Page, label: string) {
  const box = await page.evaluate(() => ({
    doc: document.documentElement.scrollWidth,
    view: document.documentElement.clientWidth,
  }))
  expect(box.doc, `${label}: no horizontal page scroll`).toBeLessThanOrEqual(box.view + 1)
}

test.describe('Address book', () => {
  test('checkout fills itself in from the saved default, and the delivery check runs by itself', async ({ page, context }) => {
    await signedIn(page, context)
    await serveAddresses(page)
    await deliverHere(page)
    await seedCart(page)
    await page.goto('/checkout')

    // Profile contact and the default address, with no typing at all.
    await expect(page.getByLabel('Full name')).toHaveValue('Jane Smith')
    await expect(page.getByLabel('Phone')).toHaveValue('07700 900000')
    await expect(page.getByLabel(/email/i)).toHaveValue('jane@example.com')
    await expect(page.getByLabel('Postcode')).toHaveValue('RH2 9AE')
    await expect(page.getByLabel('Address').first()).toHaveValue('12 Bell Street')
    await expect(page.getByLabel('Town / City')).toHaveValue('Reigate')
    await expect(page.getByLabel('County')).toHaveValue('Surrey')
    await expect(page.getByLabel(/notes for the kitchen/i)).toHaveValue('Leave at the door')

    // The fee badge resolves with zero extra clicks.
    await expect(page.getByText(/We deliver here\. Delivery £3\.50/)).toBeVisible({ timeout: 15_000 })

    const { width } = page.viewportSize()!
    await expectNoOverflow(page, `${width}px autofill`)
    await page.screenshot({ path: `e2e/__screenshots__/address-autofill-${width}.png`, fullPage: true })
  })

  test('switching between Home and Work updates the fields and re-checks delivery', async ({ page, context }) => {
    await signedIn(page, context)
    await serveAddresses(page)
    await deliverHere(page)
    await seedCart(page)
    await page.goto('/checkout')

    const home = page.getByRole('button', { name: /Home · RH2 9AE/ })
    const work = page.getByRole('button', { name: /Work · RH1 1AA/ })
    await expect(home).toHaveAttribute('aria-pressed', 'true')

    await work.click()
    await expect(page.getByLabel('Address').first()).toHaveValue('9 High Street')
    await expect(page.getByLabel('Town / City')).toHaveValue('Redhill')
    await expect(page.getByLabel('Postcode')).toHaveValue('RH1 1AA')
    await expect(work).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByText(/We deliver here/)).toBeVisible()

    await home.click()
    await expect(page.getByLabel('Address').first()).toHaveValue('12 Bell Street')
    await expect(page.getByLabel('Postcode')).toHaveValue('RH2 9AE')

    const { width } = page.viewportSize()!
    await expectNoOverflow(page, `${width}px switcher`)
    await page.screenshot({ path: `e2e/__screenshots__/address-switch-${width}.png`, fullPage: true })
  })

  test('"Use a different address" clears the address and offers to save the new one', async ({ page, context }) => {
    await signedIn(page, context)
    await serveAddresses(page)
    await deliverHere(page)
    await seedCart(page)
    await page.goto('/checkout')

    await expect(page.getByLabel('Address').first()).toHaveValue('12 Bell Street')
    await page.getByRole('button', { name: /Use a different address/ }).click()

    await expect(page.getByLabel('Address').first()).toHaveValue('')
    await expect(page.getByLabel('Postcode')).toHaveValue('')
    // Name and phone are the customer, not the address, so they stay.
    await expect(page.getByLabel('Full name')).toHaveValue('Jane Smith')
    // And the new address is offered to the book, ticked by default.
    await expect(page.getByLabel(/Save this address to my account/)).toBeChecked()
  })
})

test.describe('Address book - account hub', () => {
  // Same convention as e2e/account.spec.ts: a real local login, skipped when the
  // customer credentials are not supplied. Only the address list is stubbed, so the
  // panel is proven to render whatever the API returns.
  const EMAIL = process.env.E2E_CUSTOMER_EMAIL
  const PASSWORD = process.env.E2E_CUSTOMER_PASSWORD

  test.skip(!EMAIL || !PASSWORD, 'needs E2E_CUSTOMER_EMAIL / E2E_CUSTOMER_PASSWORD')

  test('the address book lists, labels and marks the default on /account', async ({ page }) => {
    await page.goto('/sign-in')
    await page.getByLabel(/email/i).first().fill(EMAIL!)
    await page.getByLabel(/password/i).first().fill(PASSWORD!)
    await page.getByRole('button', { name: /sign in/i }).first().click()
    await page.waitForURL((url) => !url.pathname.startsWith('/sign-in'), { timeout: 20_000 })

    await serveAddresses(page)
    await page.goto('/account?tab=profile')

    const book = page.getByRole('region', { name: 'Saved addresses' })
    await expect(book).toBeVisible({ timeout: 20_000 })
    await expect(book.getByText('Home', { exact: true })).toBeVisible()
    await expect(book.getByText('Default', { exact: false }).first()).toBeVisible()
    await expect(book.getByText('12 Bell Street')).toBeVisible()
    await expect(book.getByText('Work', { exact: true })).toBeVisible()
    await expect(book.getByRole('button', { name: /Set as default/ })).toBeVisible()
    await expect(book.getByRole('button', { name: 'Add address' })).toBeVisible()

    const { width } = page.viewportSize()!
    await expectNoOverflow(page, `${width}px address book`)
    await page.screenshot({ path: `e2e/__screenshots__/address-book-${width}.png`, fullPage: true })
  })
})

test.describe('Address book - guest', () => {
  test('a signed-out visitor sees no switcher, makes no address request, and still checks out', async ({ page }) => {
    const addressCalls: string[] = []
    page.on('request', (r) => { if (r.url().includes('/api/account/addresses')) addressCalls.push(r.url()) })
    await deliverHere(page)
    await seedCart(page)
    await page.goto('/checkout')

    // The plain form, empty, exactly as before the feature.
    await expect(page.getByLabel('Full name')).toHaveValue('')
    await expect(page.getByLabel('Postcode')).toHaveValue('')
    await expect(page.getByRole('button', { name: /Use a different address/ })).toHaveCount(0)
    await expect(page.getByLabel(/Save this address to my account/)).toHaveCount(0)

    // No 401 noise: a guest never asks for an address book.
    expect(addressCalls).toHaveLength(0)

    // And a guest can still fill the form and get the delivery check.
    await page.getByLabel('Postcode').fill('RH2 9AE')
    await expect(page.getByText(/We deliver here/)).toBeVisible({ timeout: 15_000 })

    const { width } = page.viewportSize()!
    await expectNoOverflow(page, `${width}px guest`)
    await page.screenshot({ path: `e2e/__screenshots__/address-guest-${width}.png`, fullPage: true })
  })
})
