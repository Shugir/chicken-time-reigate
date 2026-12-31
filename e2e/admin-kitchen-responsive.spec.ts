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
  '/admin/orders',
  '/admin/customers',
  '/admin/receipts',
  '/admin/delivery',
  '/admin/staff',
  '/admin/users',
  '/admin/loyalty',
  '/admin/loyalty/tiers',
  '/admin/settings',
  '/admin/marketing',
  '/admin/marketing/overview',
  '/admin/design/homepage',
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
    await nav.getByRole('link', { name: /social & tracking/i }).click()
    await page.waitForURL(/\/admin\/marketing/, { timeout: 15_000 })
    await expect(nav.evaluate((el) => el.getAttribute('inert'))).resolves.not.toBeNull()

    // From lg the sidebar is persistent and in the focus order.
    await page.setViewportSize({ width: 1024, height: 768 })
    await expect(page.getByRole('link', { name: /social & tracking/i }).first()).toBeVisible()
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
      await expect(page.getByRole('tab', { name: /^Incoming/ })).toHaveCount(0)
    }

    for (const vp of [{ width: 375, height: 812 }, { width: 768, height: 1024 }]) {
      await page.setViewportSize(vp)
      await page.goto('/kitchen', { waitUntil: 'domcontentloaded' })
      await board().first().waitFor({ state: 'attached', timeout: 20_000 })
      await page.waitForTimeout(500)

      const tabs = page.getByRole('tab')
      await expect(tabs).toHaveCount(3)
      // Staff read the columns by name, not by a dot: each tab says Incoming / Preparing /
      // Ready with its live count.
      await expect(page.getByRole('tab', { name: /^Incoming/ })).toBeVisible()
      await expect(page.getByRole('tab', { name: /^Preparing/ })).toBeVisible()
      await expect(page.getByRole('tab', { name: /^Ready/ })).toBeVisible()

      for (const phase of ['Ready', 'Incoming', 'Preparing'] as const) {
        const tab = page.getByRole('tab', { name: new RegExp(`^${phase}`) })
        await tab.click()
        await page.waitForTimeout(250)

        // The tap really switched the board: exactly one column is laid out, it is the one
        // that was tapped, it fills the width, and its tab stays highlighted.
        const laid = await board().evaluateAll((cols) => cols
          .filter((c) => c.getBoundingClientRect().width > 0)
          .map((c) => ({ phase: c.getAttribute('data-phase'), w: Math.round(c.getBoundingClientRect().width) })))
        expect(laid, `at ${vp.width}px only the chosen column is laid out`).toHaveLength(1)
        expect(laid[0]?.phase?.toLowerCase()).toBe(phase.toLowerCase())
        expect(laid[0]?.w).toBeGreaterThanOrEqual(vp.width - 2)
        await expect(tab).toHaveAttribute('aria-selected', 'true')

        // The other columns are genuinely hidden — and stay hidden for longer than a poll
        // interval, which is where the old "activePhase rewrites itself" bug snapped the
        // board back to Preparing.
        for (const other of ['Incoming', 'Preparing', 'Ready']) {
          if (other === phase) continue
          await expect(board().and(page.locator(`[data-phase="${other.toLowerCase()}"]`)),
            `${other} is hidden while ${phase} is chosen`).toBeHidden()
        }
        await page.waitForTimeout(2_500)
        const stillLaid = await board().evaluateAll((cols) => cols
          .filter((c) => c.getBoundingClientRect().width > 0)
          .map((c) => c.getAttribute('data-phase')))
        expect(stillLaid, `the board stays on ${phase} through polling/updates`).toEqual([phase.toLowerCase()])

        // The chosen column is in view and the panel is not clipped off sideways.
        await expect(page.getByRole('tabpanel', { name: phase })).toBeInViewport()
        expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1)
      }
    }
  })

  test('dispatch keeps the fleet inside the viewport below lg and switches views', async ({ page }) => {
    for (const vp of [{ width: 375, height: 812 }, { width: 768, height: 1024 }]) {
      await page.setViewportSize(vp)
      await page.goto('/admin/dispatch', { waitUntil: 'domcontentloaded' })
      await page.waitForTimeout(1200)

      // Nothing peeks off the right edge, and the two views are offered with counts.
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1)
      const inboxTab = page.getByRole('tab', { name: /^Inbox/ })
      const driversTab = page.getByRole('tab', { name: /^Drivers/ })
      await expect(inboxTab).toBeVisible()
      await expect(driversTab).toBeVisible()
      await expect(inboxTab).toContainText(/\d/)

      // Drivers view: every card fully inside the viewport, none clipped or peeking.
      await driversTab.click()
      await page.waitForTimeout(300)
      await expect(driversTab).toHaveAttribute('aria-selected', 'true')
      const cards = page.locator('[data-driver-card]')
      const count = await cards.count()
      expect(count, 'the fleet renders at least one driver card').toBeGreaterThan(0)
      for (let i = 0; i < count; i++) {
        const box = await cards.nth(i).boundingBox()
        expect(box, `driver card ${i} has a box`).not.toBeNull()
        expect(box!.x, `driver card ${i} left edge`).toBeGreaterThanOrEqual(-1)
        expect(box!.x + box!.width, `driver card ${i} right edge at ${vp.width}px`).toBeLessThanOrEqual(vp.width + 1)
        // A card whose width is a sliver would pass the edge check but still be unusable.
        expect(box!.width, `driver card ${i} is readable at ${vp.width}px`).toBeGreaterThan(vp.width >= 768 ? 300 : 260)
      }

      // Filters apply and stay in the Drivers view.
      for (const [label, re] of [['All', /^All\b/], ['On Delivery', /^On Delivery\b/], ['Available', /^Available\b/]] as const) {
        await page.getByRole('button', { name: re }).first().click()
        await page.waitForTimeout(250)
        await expect(driversTab, `${label} keeps the Drivers view`).toHaveAttribute('aria-selected', 'true')
        await expect(page.getByRole('button', { name: re }).first()).toHaveAttribute('aria-pressed', 'true')
        const shown = await cards.count()
        for (let i = 0; i < shown; i++) {
          const box = await cards.nth(i).boundingBox()
          expect(box!.x, `${label} card ${i} left edge at ${vp.width}px`).toBeGreaterThanOrEqual(-1)
          expect(box!.x + box!.width, `${label} card ${i} at ${vp.width}px`).toBeLessThanOrEqual(vp.width + 1)
        }
      }

      // Inbox view: the unassigned orders are full width with a touch-friendly Assign control
      // — the desktop drag-and-drop is not required to reach a driver on a phone.
      await inboxTab.click()
      await page.waitForTimeout(300)
      await expect(inboxTab).toHaveAttribute('aria-selected', 'true')
      // The fleet is not laid out beside the inbox any more.
      await expect(driversTab).toHaveAttribute('aria-selected', 'false')
      const inboxPane = page.locator('div').filter({ has: page.getByRole('heading', { name: 'Inbox', exact: true }) }).last()
      const inboxBox = await inboxPane.boundingBox()
      expect(inboxBox, 'the inbox pane is laid out').not.toBeNull()
      expect(inboxBox!.x, 'inbox pane left edge').toBeGreaterThanOrEqual(-1)
      expect(inboxBox!.x + inboxBox!.width, `inbox pane right edge at ${vp.width}px`).toBeLessThanOrEqual(vp.width + 1)
      const assigns = page.getByRole('combobox', { name: /assign driver/i })
      const assignCount = await assigns.count()
      for (let i = 0; i < assignCount; i++) {
        const box = await assigns.nth(i).boundingBox()
        expect(box, `assign control ${i} is rendered`).not.toBeNull()
        expect(box!.x, `assign control ${i} left edge`).toBeGreaterThanOrEqual(-1)
        expect(box!.x + box!.width, `assign control ${i} right edge at ${vp.width}px`).toBeLessThanOrEqual(vp.width + 1)
        expect(box!.height, `assign control ${i} is touch sized`).toBeGreaterThanOrEqual(40)
      }

      // The OUT / FREE stat pills also open the Drivers view with that filter.
      for (const [title, re] of [['Show drivers on delivery', /^On Delivery\b/], ['Show available drivers', /^Available\b/]] as const) {
        await inboxTab.click()
        await page.waitForTimeout(200)
        await page.locator(`button[title="${title}"]`).first().click()
        await page.waitForTimeout(250)
        await expect(driversTab, `${title} opens the Drivers view`).toHaveAttribute('aria-selected', 'true')
        await expect(page.getByRole('button', { name: re }).first()).toHaveAttribute('aria-pressed', 'true')
      }

      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1)
    }
  })

  test('dispatch keeps the Inbox beside the fleet from lg', async ({ page }) => {
    for (const vp of [{ width: 1024, height: 768 }, { width: 1440, height: 900 }]) {
      await page.setViewportSize(vp)
      await page.goto('/admin/dispatch', { waitUntil: 'domcontentloaded' })
      await page.waitForTimeout(1200)

      // The mobile view switcher is gone: both panes are on screen together.
      await expect(page.getByRole('tab', { name: /^Inbox/ })).toHaveCount(0)
      await expect(page.getByRole('tab', { name: /^Drivers/ })).toHaveCount(0)
      await expect(page.locator('[data-driver-card]').first()).toBeVisible()
      const inboxHeading = page.getByRole('heading', { name: 'Inbox', exact: true })
      await expect(inboxHeading).toBeVisible()

      const inboxBox = await inboxHeading.boundingBox()
      const firstCard = await page.locator('[data-driver-card]').first().boundingBox()
      expect(inboxBox!.x, 'inbox sits on the left').toBeLessThan(firstCard!.x)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1)
    }
  })

  test('dispatch header offers a one-tap Kitchen link at every width', async ({ page }) => {
    for (const vp of [{ width: 375, height: 812 }, { width: 768, height: 1024 }, { width: 1440, height: 900 }, { width: 1520, height: 900 }]) {
      await page.setViewportSize(vp)
      await page.goto('/admin/dispatch', { waitUntil: 'domcontentloaded' })
      await page.waitForTimeout(1200)

      const kitchen = page.locator('header').getByRole('link', { name: 'Kitchen', exact: true })
      await expect(kitchen).toBeVisible()
      await expect(kitchen).toHaveAttribute('href', '/kitchen')

      // Fully inside the header and the viewport, with a real touch target.
      const box = await kitchen.boundingBox()
      expect(box, 'kitchen link has a box').not.toBeNull()
      expect(box!.x, `kitchen link left edge @ ${vp.width}px`).toBeGreaterThanOrEqual(0)
      expect(box!.x + box!.width, `kitchen link right edge @ ${vp.width}px`).toBeLessThanOrEqual(vp.width)
      expect(box!.height, `kitchen link height @ ${vp.width}px`).toBeGreaterThanOrEqual(40)
      expect(box!.width, `kitchen link width @ ${vp.width}px`).toBeGreaterThanOrEqual(40)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1)

      // The neighbours it must not displace: the back-to-admin icon link (no accessible
      // name below sm, where its label is hidden) and the refresh control.
      await expect(page.locator('header').getByRole('link', { name: 'Kitchen', exact: true })
        .locator('xpath=preceding-sibling::a')).toHaveAttribute('href', '/admin')
      await expect(page.locator('header').getByRole('button', { name: /refresh/i }).last()).toBeVisible()
      expect(await page.locator('header').evaluate((h) => h.scrollWidth - h.clientWidth), `header overflows @ ${vp.width}px`).toBeLessThanOrEqual(1)
    }
  })

  test('the Kitchen link on a phone lands on the kitchen board', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 })
    await page.goto('/admin/dispatch', { waitUntil: 'domcontentloaded' })
    await page.waitForTimeout(1000)

    await page.locator('header').getByRole('link', { name: 'Kitchen', exact: true }).click()
    await page.waitForURL(/\/kitchen$/, { timeout: 15_000 })
    await expect(page.locator('[data-phase]').first()).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1)
  })
})
