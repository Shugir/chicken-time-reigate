import { test, expect, type Page } from '@playwright/test'

/**
 * Admin Console and Kitchen Display across the four working viewports.
 *
 * Every route under /kitchen and /admin is opened as a real owner and checked for:
 *  - no horizontal page overflow,
 *  - no console or page errors,
 *  - the board / tables staying reachable (columns laid out, tables inside their own
 *    scroll container rather than widening the page).
 *
 * Plus the two interaction contracts: the admin drawer opens, navigates and closes, and
 * the phone kitchen switcher swaps one full-width column for another while desktop keeps
 * the three-column board.
 *
 * Needs a local staff login (same env as the rest of the admin suite); skips without one.
 */

const EMAIL = process.env.E2E_ADMIN_EMAIL
const PASSWORD = process.env.E2E_ADMIN_PASSWORD

const VIEWPORTS = [
  { name: '375x812', width: 375, height: 812 },
  { name: '768x1024', width: 768, height: 1024 },
  { name: '1024x768', width: 1024, height: 768 },
  { name: '1440x900', width: 1440, height: 900 },
]

const ROUTES = [
  '/kitchen',
  '/admin',
  '/admin/dashboard',
  '/admin/analytics',
  '/admin/categories',
  '/admin/deals',
  '/admin/promotions',
  '/admin/dispatch',
  '/admin/drivers',
  '/admin/receipts',
  '/admin/delivery',
  '/admin/staff',
  '/admin/users',
  '/admin/loyalty',
  '/admin/loyalty/tiers',
  '/admin/settings',
  '/admin/marketing',
]

async function signIn(page: Page) {
  await page.goto('/sign-in', { waitUntil: 'domcontentloaded' })
  await page.getByLabel(/email/i).first().fill(EMAIL!)
  await page.getByLabel(/password/i).first().fill(PASSWORD!)
  await page.getByRole('button', { name: /sign in|log in/i }).first().click()
  await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'), { timeout: 30_000 })
}

/** Collects console errors and uncaught exceptions for the life of the page. */
function watchErrors(page: Page) {
  const errors: string[] = []
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)) })
  page.on('pageerror', (e) => errors.push('pageerror: ' + String(e).slice(0, 200)))
  return errors
}

test.describe('Admin & Kitchen responsive', () => {
  test.skip(!EMAIL || !PASSWORD, 'needs E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD')
  test.describe.configure({ timeout: 180_000 })

  test.beforeEach(async ({ page }) => {
    await signIn(page)
  })

  test('every route fits every viewport with no console errors', async ({ page }) => {
    const errors = watchErrors(page)
    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height })
      for (const route of ROUTES) {
        await page.goto(route, { waitUntil: 'domcontentloaded' })
        await page.waitForTimeout(350)

        const overflow = await page.evaluate(() =>
          document.documentElement.scrollWidth - window.innerWidth)
        expect(overflow, `${route} @ ${vp.name} overflows horizontally by ${overflow}px`).toBeLessThanOrEqual(1)
      }
      // One assertion per viewport keeps the failure message readable.
      expect(errors, `console/page errors:\n${errors.join('\n')}`).toEqual([])
    }
  })

  test('admin drawer opens, navigates and closes below lg', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 })
    await page.goto('/admin/dashboard', { waitUntil: 'domcontentloaded' })

    const nav = page.locator('#admin-nav')
    const open = page.getByRole('button', { name: /open navigation/i })

    // Closed: off-canvas and inert.
    expect(await nav.evaluate((el) => el.getAttribute('inert'))).not.toBeNull()

    await open.click()
    await expect(nav).toBeVisible()
    await expect(nav.evaluate((el) => el.getAttribute('inert'))).resolves.toBeNull()
    // Background scroll is locked while the drawer is up.
    expect(await page.evaluate(() => document.body.style.overflow)).toBe('hidden')

    // Escape closes it.
    await page.keyboard.press('Escape')
    await expect(nav.evaluate((el) => el.getAttribute('inert'))).resolves.not.toBeNull()
    expect(await page.evaluate(() => document.body.style.overflow)).toBe('')

    // Opening, then following a link, closes it and lands on the new page.
    await open.click()
    await nav.getByRole('link', { name: /marketing & seo/i }).click()
    await page.waitForURL(/\/admin\/marketing/, { timeout: 15_000 })
    await expect(nav.evaluate((el) => el.getAttribute('inert'))).resolves.not.toBeNull()

    // From lg the sidebar is persistent and in the focus order.
    await page.setViewportSize({ width: 1024, height: 768 })
    await expect(page.getByRole('link', { name: /marketing & seo/i }).first()).toBeVisible()
    expect(await nav.evaluate((el) => el.getAttribute('inert'))).toBeNull()
  })

  test('kitchen board is three columns on desktop and one tab-switched column below lg', async ({ page }) => {
    const board = () => page.locator('[data-phase]')

    for (const vp of [{ width: 1024, height: 768 }, { width: 1440, height: 900 }]) {
      await page.setViewportSize(vp)
      await page.goto('/kitchen', { waitUntil: 'domcontentloaded' })
      await board().first().waitFor({ state: 'attached', timeout: 20_000 })
      await page.waitForTimeout(500)

      // Auto-Accept is OFF by default, so all three columns are present and laid out.
      await expect(board()).toHaveCount(3)
      const widths = await board().evaluateAll((cols) => cols.map((c) => Math.round(c.getBoundingClientRect().width)))
      widths.forEach((w, i) => expect(w, `column ${i} width at ${vp.width}px`).toBeGreaterThan(150))
      // They sit side by side, not stacked.
      const tops = await board().evaluateAll((cols) => cols.map((c) => Math.round(c.getBoundingClientRect().top)))
      expect(new Set(tops).size, 'columns share one row').toBe(1)
      // The switcher is not shown once the real board fits.
      await expect(page.getByRole('tab', { name: /show incoming column/i })).toBeHidden()
    }

    for (const vp of [{ width: 375, height: 812 }, { width: 768, height: 1024 }]) {
      await page.setViewportSize(vp)
      await page.goto('/kitchen', { waitUntil: 'domcontentloaded' })
      await board().first().waitFor({ state: 'attached', timeout: 20_000 })
      await page.waitForTimeout(500)

      const tabs = page.getByRole('tab')
      await expect(tabs).toHaveCount(3)

      for (const phase of ['incoming', 'preparing', 'ready']) {
        await page.getByRole('tab', { name: new RegExp(`show ${phase} column`, 'i') }).click()
        await page.waitForTimeout(200)
        const laid = await board().evaluateAll((cols) => cols
          .filter((c) => c.parentElement && getComputedStyle(c.parentElement).display !== 'none')
          .map((c) => ({ phase: c.getAttribute('data-phase'), w: Math.round(c.getBoundingClientRect().width) })))
        expect(laid, `at ${vp.width}px only the chosen column is laid out`).toHaveLength(1)
        expect(laid[0].phase).toBe(phase)
        expect(laid[0].w).toBeGreaterThanOrEqual(vp.width - 2)
        expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1)
      }
    }
  })
})
