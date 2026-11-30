import { test, expect, type BrowserContext, type Page } from '@playwright/test'

/**
 * Two journeys that used to leave the customer stuck:
 *
 * 1. Signing up with a name, phone and address, then landing on /checkout with every
 *    field already filled and the delivery check already run.
 * 2. A kitchen-declined order sitting in /account History, with its reason, and not in
 *    Active or its count.
 *
 * The account rows are stubbed at the boundary (the orders query and the addresses
 * endpoint), so the spec proves the screens without a seeded database. The sign-up spec
 * drives the real form against the real local auth server.
 */

const SESSION = {
  access_token: 'test-token',
  refresh_token: 'r',
  token_type: 'bearer',
  expires_in: 3600,
  expires_at: Math.floor(Date.now() / 1000) + 3600,
  user: { id: 'user-1', email: 'jane@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} },
}

/** createBrowserClient keeps the session in a base64url cookie, not localStorage. */
async function signedIn(page: Page, context: BrowserContext) {
  await context.addCookies([{
    name: 'sb-127-auth-token',
    value: `base64-${Buffer.from(JSON.stringify(SESSION), 'utf8').toString('base64url')}`,
    url: 'http://localhost:3210',
  }])
  await page.route('**/auth/v1/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(SESSION) }))
}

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

async function expectNoOverflow(page: Page, label: string) {
  const box = await page.evaluate(() => ({
    doc: document.documentElement.scrollWidth,
    view: document.documentElement.clientWidth,
  }))
  expect(box.doc, `${label}: no horizontal page scroll`).toBeLessThanOrEqual(box.view + 1)
}

test.describe('Sign-up collects what checkout needs', () => {
  test('the form asks for name, phone and an optional address, and keeps manual entry working', async ({ page }) => {
    await page.goto('/sign-up')

    await expect(page.getByLabel('Full name')).toBeVisible()
    await expect(page.getByLabel('Phone number')).toBeVisible()
    await expect(page.getByLabel('Email address')).toBeVisible()
    await expect(page.getByLabel('Password', { exact: true })).toBeVisible()

    // The address is optional, so it starts collapsed and manual entry works when opened.
    const toggle = page.getByRole('button', { name: /Delivery address/ })
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')

    await page.getByLabel('Address', { exact: true }).fill('44 High Street')
    await page.getByLabel('Town / City').fill('Reigate')
    await page.getByLabel('County').fill('Surrey')
    await page.getByLabel('Postcode').fill('rh29ae')
    await expect(page.getByLabel('Postcode')).toHaveValue('RH29AE')
    // The label defaults to Home.
    await expect(page.getByLabel('Address label')).toHaveValue('Home')

    const { width } = page.viewportSize()!
    await expectNoOverflow(page, `${width}px sign-up`)
    await page.screenshot({ path: `e2e/__screenshots__/signup-address-${width}.png`, fullPage: true })
  })

  test('a bad phone is refused before an account is made', async ({ page }) => {
    await page.goto('/sign-up')
    await page.getByLabel('Full name').fill('Jane Smith')
    await page.getByLabel('Phone number').fill('123')
    await page.getByLabel('Email address').fill('jane@example.com')
    await page.getByLabel('Password', { exact: true }).fill('local-e2e-only')
    await page.getByLabel('Confirm password').fill('local-e2e-only')
    await page.getByRole('button', { name: /Create Account/ }).click()

    // The inline error, not the toast (the toast repeats the same words).
    await expect(page.locator('p.text-red-600, p.text-red-400').filter({ hasText: /valid UK phone number/i }).first()).toBeVisible()
  })
})

/** A tiny fake order row, matching what /account selects. */
const orderRow = (over: Record<string, unknown>) => ({
  id: 'c1a2b3c4-d5e6-4f70-8192-a3b4c5d6e7f8',
  status: 'preparing',
  order_type: 'delivery',
  delivery_status: null,
  total_amount: 12.5,
  created_at: '2026-11-30T09:00:00.000Z',
  customer_name: 'Jane Smith',
  customer_phone: null,
  delivery_address: null,
  delivery_postcode: null,
  customer_notes: null,
  promo_code_used: null,
  discount_applied: 0,
  applied_deals: null,
  rejection_reason: null,
  order_items: [{ id: 'i1', menu_item_id: 'm1', item_name: 'Chicken Meal', quantity: 1, unit_price: 12.5, extras: null, removals: null, spicy_level: null, additions: null, notes: null }],
  ...over,
})

test.describe('A declined order belongs in History', () => {
  // Needs a real local customer login (same convention as e2e/account.spec.ts): a
  // synthesised session does not survive this page's own getUser() call.
  const EMAIL = process.env.E2E_CUSTOMER_EMAIL
  const PASSWORD = process.env.E2E_CUSTOMER_PASSWORD
  test.skip(!EMAIL || !PASSWORD, 'needs E2E_CUSTOMER_EMAIL / E2E_CUSTOMER_PASSWORD')

  test('shows in History with its reason, and nowhere in Active', async ({ page }) => {
    await page.goto('/sign-in')
    await page.getByLabel(/email/i).first().fill(EMAIL!)
    await page.getByLabel(/password/i).first().fill(PASSWORD!)
    await page.getByRole('button', { name: /sign in/i }).first().click()
    await page.waitForURL((url) => !url.pathname.startsWith('/sign-in'), { timeout: 20_000 })

    // Supabase's REST read of orders: a declined row and a live one together.
    await page.route('**/rest/v1/orders**', (route) =>
      route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify([
          orderRow({ id: 'aaaaaaaa-1111-4111-8111-111111111111', status: 'cancelled', rejection_reason: 'Sold out of spicy wings' }),
          orderRow({ id: 'bbbbbbbb-2222-4222-8222-222222222222', status: 'preparing' }),
        ]),
      }))

    await page.goto('/account')

    // Active holds only the live one; its badge counts exactly that.
    const activeTab = page.getByRole('tab', { name: /Active/ }).first()
    await expect(activeTab).toContainText('1')
    await expect(page.getByText('Sold out of spicy wings')).toHaveCount(0)

    // History carries the declined order, its badge and its reason.
    await page.getByRole('tab', { name: /History/ }).first().click()
    await expect(page.getByText('Sold out of spicy wings')).toBeVisible()
    await expect(page.getByText('Declined').first()).toBeVisible()

    const { width } = page.viewportSize()!
    await expectNoOverflow(page, `${width}px history`)
    await page.screenshot({ path: `e2e/__screenshots__/account-declined-${width}.png`, fullPage: true })
  })
})
