import { test, expect, type Page, type Route } from '@playwright/test'

/**
 * Kitchen Display manual acceptance: the Auto-Accept toggle and the Incoming
 * Accept / Reject flow.
 *
 * The kitchen page is a staff surface behind auth, so the spec serves its three
 * endpoints directly instead of signing in. That keeps the test about the UI and
 * the request the UI sends — the exact JSON bodies are the real routes' shapes.
 */

const INCOMING_ORDER = {
  id: 'aaaaaaaa-1111-2222-3333-444444444444',
  status: 'pending_approval' as const,
  total_amount: 25.99,
  created_at: new Date(Date.now() - 3 * 60_000).toISOString(),
  customer_name: 'Jane Smith',
  customer_phone: '01737 000000',
  delivery_address: '12 Bell Street',
  delivery_postcode: 'RH2 9AE',
  customer_notes: null,
  order_type: 'delivery' as const,
  scheduled_for: null,
  rejection_reason: null,
  order_items: [
    { id: 'i1', item_name: 'Chicken Meal', quantity: 1, unit_price: 4.5, extras: [], removals: [], notes: null },
    { id: 'i2', item_name: 'Spicy Wings', quantity: 1, unit_price: 3, extras: [], removals: [], notes: null },
  ],
}

/** Answers every call the kitchen dashboard makes on first paint. */
async function serveKitchen(
  page: Page,
  opts: {
    autoAccept: boolean
    orders?: typeof INCOMING_ORDER[]
    onToggle?: (body: { auto_accept_orders: boolean }) => { ok: boolean }
    onDecision?: (action: 'accept' | 'reject') => { ok: boolean; error?: string }
  },
) {
  const decisions: ('accept' | 'reject')[] = []
  const toggles: boolean[] = []

  await page.route('**/api/kitchen/settings', async (route: Route) => {
    if (route.request().method() === 'PATCH') {
      const body = route.request().postDataJSON() as { auto_accept_orders: boolean }
      toggles.push(body.auto_accept_orders)
      const result = opts.onToggle?.(body) ?? { ok: true }
      await route.fulfill({
        status: result.ok ? 200 : 500,
        contentType: 'application/json',
        body: JSON.stringify(
          result.ok ? { auto_accept_orders: body.auto_accept_orders } : { error: 'Could not save' },
        ),
      })
      return
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ auto_accept_orders: opts.autoAccept }),
    })
  })

  await page.route('**/api/kitchen/orders/*/accept', async (route: Route) => {
    decisions.push('accept')
    const result = opts.onDecision?.('accept') ?? { ok: true }
    await route.fulfill({
      status: result.ok ? 200 : 409,
      contentType: 'application/json',
      body: JSON.stringify(result.ok ? { success: true, outcome: 'captured' } : { error: result.error }),
    })
  })

  await page.route('**/api/kitchen/orders/*/reject', async (route: Route) => {
    decisions.push('reject')
    const result = opts.onDecision?.('reject') ?? { ok: true }
    await route.fulfill({
      status: result.ok ? 200 : 502,
      contentType: 'application/json',
      body: JSON.stringify(result.ok ? { success: true } : { error: result.error }),
    })
  })

  // The real orders list, minus anything the kitchen no longer shows after a decision.
  await page.route('**/api/kitchen/orders', async (route: Route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(decisions.length > 0 ? [] : (opts.orders ?? [])),
    })
  })

  // Realtime is a websocket to Supabase; block it so the page is not touched by it.
  await page.route('**/realtime/v1/**', (route) => route.abort())

  return { decisions, toggles }
}

const EMAIL = process.env.E2E_ADMIN_EMAIL
const PASSWORD = process.env.E2E_ADMIN_PASSWORD

/**
 * Seeds a real Supabase session cookie without driving the sign-in form.
 *
 * The acceptance tests stub `/api/kitchen/*`, so what they need from a login is
 * only the session that `proxy.ts` checks before it will render /kitchen at all.
 * Minting it through the local auth API is faster and cannot flake on a UI detail,
 * and it keeps these UI tests running on a machine with the local stack but no
 * seeded form flow.
 */
async function seedSession(page: Page) {
  if (!EMAIL || !PASSWORD) return
  const res = await page.request.post('http://127.0.0.1:54321/auth/v1/token?grant_type=password', {
    headers: {
      apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '',
      'Content-Type': 'application/json',
    },
    data: { email: EMAIL, password: PASSWORD },
  })
  if (!res.ok()) return
  const session = await res.json()
  // The browser client stores the whole session JSON, base64-encoded, in this cookie.
  const encoded = 'base64-' + Buffer.from(JSON.stringify(session)).toString('base64')
  await page.context().addCookies([{ name: 'sb-127-auth-token', value: encoded, url: 'http://localhost:3210' }])
}

/**
 * The kitchen is a staff surface: proxy.ts bounces a signed-out visitor to
 * /sign-in before any of the page runs. There is no way to fake that gate
 * client-side, so the spec needs a real local staff login and skips without one.
 */
/**
 * Signs in as local staff. Waits for the signed-in destination rather than
 * `networkidle`: the kitchen page holds a Supabase realtime websocket open, so
 * the network never goes idle and that wait timed out at 60s.
 */
async function signIn(page: Page) {
  await page.goto('/sign-in')
  await page.getByLabel(/email/i).first().fill(EMAIL!)
  await page.getByLabel(/password/i).first().fill(PASSWORD!)
  await page.getByRole('button', { name: /sign in/i }).first().click()
  await page.waitForURL((url) => !url.pathname.startsWith('/sign-in'), { timeout: 20_000 })
}

test.describe('Kitchen auto-accept toggle', () => {
  test.skip(!EMAIL || !PASSWORD, 'needs E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD')

  test.beforeEach(async ({ page }) => {
    await signIn(page)
  })

  test('shows ON when the shop auto-accepts', async ({ page }) => {
    await serveKitchen(page, { autoAccept: true })
    await page.goto('/kitchen')

    const toggle = page.getByRole('switch', { name: 'Auto-accept orders' })
    await expect(toggle).toBeVisible()
    await expect(toggle).toHaveAttribute('aria-checked', 'true')
    await expect(toggle).toContainText('Auto-Accept: ON')
  })

  test('switches OFF and persists the choice', async ({ page }) => {
    const { toggles } = await serveKitchen(page, { autoAccept: true })
    await page.goto('/kitchen')

    await page.getByRole('switch', { name: 'Auto-accept orders' }).click()

    await expect(page.getByRole('switch', { name: 'Auto-accept orders' })).toHaveAttribute('aria-checked', 'false')
    expect(toggles).toEqual([false])
  })

  test('says so when the setting will not save, and stays ON', async ({ page }) => {
    await serveKitchen(page, { autoAccept: true, onToggle: () => ({ ok: false }) })
    await page.goto('/kitchen')

    await page.getByRole('switch', { name: 'Auto-accept orders' }).click()

    await expect(page.getByText('Could not save', { exact: false })).toBeVisible()
    await expect(page.getByRole('switch', { name: 'Auto-accept orders' })).toHaveAttribute('aria-checked', 'true')
  })
})

test.describe('Kitchen incoming orders', () => {
  test.skip(!EMAIL || !PASSWORD, 'needs E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD')

  test.beforeEach(async ({ page }) => {
    await seedSession(page)
  })

  test('hides the Incoming column while auto-accept is ON', async ({ page }) => {
    await serveKitchen(page, { autoAccept: true, orders: [INCOMING_ORDER] })
    await page.goto('/kitchen')

    // Nothing to decide when the shop accepts everything automatically: the Incoming
    // column (and its phone/tablet tab) is not rendered at all.
    await expect(page.getByRole('tabpanel', { name: 'Incoming' })).toHaveCount(0)
  })

  test('shows an authorised order in Incoming with both decisions', async ({ page }) => {
    await serveKitchen(page, { autoAccept: false, orders: [INCOMING_ORDER] })
    await page.goto('/kitchen')

    // Scoped to the column itself: below lg its header is hidden and the tab carries the
    // name, above lg the header shows it. Either way the Incoming column is on screen.
    await expect(page.getByRole('tabpanel', { name: 'Incoming' })).toBeVisible()
    await expect(page.getByText('Card authorised', { exact: false })).toBeVisible()
    await expect(page.getByRole('button', { name: /Accept & charge/ })).toBeVisible()
    await expect(page.getByRole('button', { name: /Reject & release/ })).toBeVisible()
  })

  test('Accept posts to the accept route and clears the card', async ({ page }) => {
    const { decisions } = await serveKitchen(page, { autoAccept: false, orders: [INCOMING_ORDER] })
    await page.goto('/kitchen')

    await page.getByRole('button', { name: /Accept & charge/ }).click()

    await expect(page.getByRole('button', { name: /Accept & charge/ })).toHaveCount(0)
    expect(decisions).toEqual(['accept'])
  })

  test('Reject posts to the reject route', async ({ page }) => {
    const { decisions } = await serveKitchen(page, { autoAccept: false, orders: [INCOMING_ORDER] })
    await page.goto('/kitchen')

    await page.getByRole('button', { name: /Reject & release/ }).click()

    await expect(page.getByRole('button', { name: /Reject & release/ })).toHaveCount(0)
    expect(decisions).toEqual(['reject'])
  })

  test('surfaces an expired authorisation instead of pretending it worked', async ({ page }) => {
    await serveKitchen(page, {
      autoAccept: false,
      orders: [INCOMING_ORDER],
      onDecision: () => ({ ok: false, error: 'The card authorisation has expired.' }),
    })
    await page.goto('/kitchen')

    await page.getByRole('button', { name: /Accept & charge/ }).click()

    await expect(page.getByText('The card authorisation has expired.', { exact: false })).toBeVisible()
    // The order is still there to act on, because nothing was captured.
    await expect(page.getByRole('button', { name: /Accept & charge/ })).toBeVisible()
  })
})
