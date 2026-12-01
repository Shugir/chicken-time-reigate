/**
 * Store Maintenance Mode, end to end against the local stack.
 *
 * The dangerous property here is "the local shop must never be left closed", so:
 *  - the toggle is driven through the real PATCH endpoint with the owner session the
 *    rest of the admin suite uses,
 *  - `afterAll` turns it off even when a test fails,
 *  - and a guard test refuses to start if it was somehow left on before this file ran.
 *
 * Guests and customers are separate browser contexts, so the owner session never leaks
 * into a "guest" request.
 */
import { test, expect, type Browser, type Page } from '@playwright/test'

const BASE = process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:3210'
const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD

// A regular customer: a signed-in user with no staff_permissions row. The same fixture
// the account suite uses.
const CUSTOMER_EMAIL = process.env.E2E_CUSTOMER_EMAIL
const CUSTOMER_PASSWORD = process.env.E2E_CUSTOMER_PASSWORD

const MESSAGE = 'The fryers are being deep-cleaned. Back very soon.'
const ETA = 'Back at 6:00 PM'

const VIEWPORTS = [
  { name: '375x812', width: 375, height: 812 },
  { name: '768x1024', width: 768, height: 1024 },
  { name: '1440x900', width: 1440, height: 900 },
]

test.skip(!ADMIN_EMAIL || !ADMIN_PASSWORD, 'needs E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD')
test.describe.configure({ mode: 'serial', timeout: 180_000 })

async function signIn(page: Page, email: string, password: string) {
  await page.goto(`${BASE}/sign-in`, { waitUntil: 'domcontentloaded' })
  await page.getByLabel(/email/i).first().fill(email)
  await page.getByLabel(/password/i).first().fill(password)
  await page.getByRole('button', { name: /sign in|log in/i }).first().click()
  await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'), { timeout: 30_000 })
}

/** Toggle through the real admin endpoint, from a page that already holds the session. */
async function setMaintenance(page: Page, on: boolean, extra: Record<string, unknown> = {}) {
  return page.evaluate(async ({ on, extra }) => {
    const res = await fetch('/api/admin/store-settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ maintenance_mode: on, ...extra }),
    })
    return { status: res.status, body: await res.json() }
  }, { on, extra })
}

/** The gate caches the flag for ~1.5s to avoid hammering the DB; wait past it. */
async function settle() {
  await new Promise((r) => setTimeout(r, 2_000))
}

async function newGuest(browser: Browser, viewport = { width: 1280, height: 900 }) {
  const context = await browser.newContext({ viewport })
  const page = await context.newPage()
  return { context, page }
}

test('maintenance mode', async ({ browser, page: ownerPage }) => {
  await signIn(ownerPage, ADMIN_EMAIL!, ADMIN_PASSWORD!)

  try {
    // Refuse to run against a shop that was already closed by a previous failure.
    const state = await ownerPage.evaluate(async () => {
      const r = await fetch('/api/admin/store-settings', { cache: 'no-store' })
      return (await r.json()) as { maintenance_mode?: boolean }
    })
    expect(state.maintenance_mode, 'local shop was already in maintenance before the run').toBe(false)

    // ── OFF: normal traffic is untouched ────────────────────────────────────
    const offGuest = await newGuest(browser)
    for (const route of ['/', '/order', '/deals']) {
      const res = await offGuest.page.goto(BASE + route, { waitUntil: 'domcontentloaded' })
      expect(res!.status(), `${route} while open`).toBe(200)
    }
    // /maintenance is not a public page while the shop is open.
    await offGuest.page.goto(`${BASE}/maintenance`, { waitUntil: 'domcontentloaded' })
    await expect(offGuest.page).toHaveURL(`${BASE}/`)
    await offGuest.context.close()

    // ── Turn it ON, with a custom message and ETA ───────────────────────────
    const on = await setMaintenance(ownerPage, true, {
      maintenance_message: MESSAGE,
      maintenance_eta: ETA,
    })
    expect(on.status).toBe(200)
    expect(on.body.maintenance_mode).toBe(true)
    await settle()

    // ── Guest: 503 maintenance page everywhere, at every width ──────────────
    for (const vp of VIEWPORTS) {
      const guest = await newGuest(browser, { width: vp.width, height: vp.height })
      for (const route of ['/', '/order', '/deals']) {
        const res = await guest.page.goto(BASE + route, { waitUntil: 'domcontentloaded' })
        expect(res!.status(), `${route} while closed @ ${vp.name}`).toBe(503)

        const headers = res!.headers()
        expect(headers['retry-after']).toBe('3600')
        expect(headers['cache-control']).toBe('no-store')
        expect(headers['x-robots-tag']).toBe('noindex, nofollow')

        await expect(guest.page.getByRole('heading', { name: /we.ll be right back/i })).toBeVisible()
        await expect(guest.page.getByText(MESSAGE)).toBeVisible()
        await expect(guest.page.getByText(ETA)).toBeVisible()
        await expect(guest.page.getByRole('link', { name: /staff sign in/i })).toHaveAttribute('href', '/sign-in')

        const overflow = await guest.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
        expect(overflow, `${route} overflows @ ${vp.name}`).toBeLessThanOrEqual(1)
      }
      await guest.context.close()
    }

    // ── Sign-in stays reachable while closed ───────────────────────────────
    const signInGuest = await newGuest(browser)
    expect((await signInGuest.page.goto(`${BASE}/sign-in`, { waitUntil: 'domcontentloaded' }))!.status()).toBe(200)
    await signInGuest.context.close()

    // ── Regular customer: same 503, and checkout is refused ────────────────
    test.skip(!CUSTOMER_EMAIL || !CUSTOMER_PASSWORD, 'needs E2E_CUSTOMER_EMAIL / E2E_CUSTOMER_PASSWORD')
    const customer = await newGuest(browser, { width: 375, height: 812 })
    // Signing in has to complete BEFORE the gate redirects inside the app, and /sign-in
    // stays open while the shop is closed, so the fixture can log in normally.
    await signIn(customer.page, CUSTOMER_EMAIL!, CUSTOMER_PASSWORD!)

    // A customer on a storefront route gets the maintenance page, not the site.
    const customerRes = await customer.page.goto(`${BASE}/order`, { waitUntil: 'domcontentloaded' })
    expect(customerRes!.status(), 'customer storefront while closed').toBe(503)
    await expect(customer.page.getByRole('heading', { name: /we.ll be right back/i })).toBeVisible()
    await expect(customer.page.getByText(MESSAGE)).toBeVisible()

    const checkout = await customer.page.evaluate(async () => {
      const r = await fetch('/api/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: [] }),
      })
      return { status: r.status, body: await r.json() }
    })
    expect(checkout.status).toBe(503)
    expect(checkout.body).toEqual({
      error: 'maintenance_mode',
      message: 'Store is currently under maintenance.',
    })
    await customer.context.close()

    // ── Admin keeps the whole site, plus the reminder banner ───────────────
    for (const route of ['/', '/order']) {
      const res = await ownerPage.goto(BASE + route, { waitUntil: 'domcontentloaded' })
      expect(res!.status(), `admin ${route} while closed`).toBe(200)
      await expect(ownerPage.getByText(/maintenance mode is on/i)).toBeVisible()
    }
    for (const route of ['/admin/settings', '/kitchen']) {
      const res = await ownerPage.goto(BASE + route, { waitUntil: 'domcontentloaded' })
      expect(res!.status(), `admin ${route} while closed`).toBe(200)
    }

    // Staff can preview the page while it is on.
    await ownerPage.goto(`${BASE}/maintenance?preview=1`, { waitUntil: 'domcontentloaded' })
    await expect(ownerPage.getByText(MESSAGE)).toBeVisible()

    // …and the settings card offers a way back to the storefront it is hiding.
    await ownerPage.goto(`${BASE}/admin/settings`, { waitUntil: 'domcontentloaded' })
    await expect(ownerPage.getByRole('link', { name: /view storefront/i })).toHaveAttribute('href', '/')
    await expect(ownerPage.getByRole('link', { name: /preview page/i }))
      .toHaveAttribute('href', '/maintenance?preview=1')
  } finally {
    // ── Always reopen the shop ─────────────────────────────────────────────
    await ownerPage.goto(`${BASE}/admin/settings`, { waitUntil: 'domcontentloaded' }).catch(() => {})
    await setMaintenance(ownerPage, false, { maintenance_message: null, maintenance_eta: null }).catch(() => {})
  }

  // ── OFF again: customers are back in ────────────────────────────────────
  await settle()
  const back = await newGuest(browser)
  for (const route of ['/', '/order']) {
    const res = await back.page.goto(BASE + route, { waitUntil: 'domcontentloaded' })
    expect(res!.status(), `${route} after reopening`).toBe(200)
  }
  await back.page.goto(`${BASE}/maintenance`, { waitUntil: 'domcontentloaded' })
  await expect(back.page).toHaveURL(`${BASE}/`)
  await back.context.close()
})
