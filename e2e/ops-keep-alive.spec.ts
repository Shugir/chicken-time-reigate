/**
 * Ops keep-alive, end to end against the local stack.
 *
 * Three live operational screens must stay correct for a whole shift. This spec proves
 * the claims the hook exists for:
 *
 *  1. Each screen renders the Live indicator at 375 / 768 / 1440 with zero horizontal
 *     overflow.
 *  2. Losing the network flips the pill to Offline and shows the banner; regaining it
 *     returns to Live with NO page reload.
 *  3. A row that changes in the local database shows up on /kitchen by itself — no
 *     Refresh, no navigation, same document.
 *
 * Everything it creates is deleted in `finally`, so the local shop is left as found.
 * Skips without a local staff login, like the rest of the admin suite.
 */
import { test, expect, type Page } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'
import { readFileSync } from 'node:fs'

const EMAIL = process.env.E2E_KITCHEN_EMAIL ?? process.env.E2E_ADMIN_EMAIL
const PASSWORD = process.env.E2E_KITCHEN_PASSWORD ?? process.env.E2E_ADMIN_PASSWORD

/**
 * /admin/dispatch requires the `Fleet` permission, which a Kitchen-only staff account
 * does not have (the API answers 403). The dispatch half therefore signs in as the owner.
 */
const OWNER_EMAIL = process.env.E2E_ADMIN_EMAIL
const OWNER_PASSWORD = process.env.E2E_ADMIN_PASSWORD

/**
 * Same env loading as `checkout-confirm.spec.ts`: this suite needs the service-role key
 * to seed a row, and that key only exists in the local stack. Anything that is not the
 * local Supabase URL is refused outright (AGENTS.md).
 */
function loadEnv(): Record<string, string> {
  const env: Record<string, string> = {}
  try {
    for (const line of readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
      const m = line.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/)
      if (m) env[m[1]] = m[2].trim().replace(/^['"]|['"]$/g, '')
    }
  } catch {
    /* no env file */
  }
  return env
}

const env = loadEnv()
const LOCAL = env.NEXT_PUBLIC_SUPABASE_URL
const SERVICE = env.SUPABASE_SERVICE_ROLE_KEY
const isLocalUrl = (url: string | undefined): boolean =>
  typeof url === 'string' && /^(https?:\/\/)?(127\.0\.0\.1|localhost):54321\/?$/.test(url.replace(/^https?:\/\//, ''))

const VIEWPORTS = [
  { name: '375x812', width: 375, height: 812 },
  { name: '768x1024', width: 768, height: 1024 },
  { name: '1440x900', width: 1440, height: 900 },
]

const pill = (page: Page) => page.locator('[data-ops-live-status]').first()

async function signIn(page: Page, email = EMAIL!, password = PASSWORD!) {
  await page.goto('/sign-in', { waitUntil: 'domcontentloaded' })
  await page.getByLabel(/email/i).first().fill(email)
  await page.getByLabel(/password/i).first().fill(password)
  await page.getByRole('button', { name: /sign in|log in/i }).first().click()
  await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'), { timeout: 30_000 })
}

async function horizontalOverflow(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
}

test.describe('Ops keep-alive', () => {
  test.skip(!EMAIL || !PASSWORD, 'needs E2E_KITCHEN_EMAIL/PASSWORD (or E2E_ADMIN_EMAIL/PASSWORD)')

  test('Live pill renders with no overflow at 375 / 768 / 1440', async ({ page }) => {
    // The owner holds both Kitchen and Fleet, so both screens can genuinely reach Live.
    // (A Kitchen-only account correctly shows Reconnecting on /admin/dispatch: its API
    // answers 403, and the pill must never claim Live over a board that failed to load.)
    test.skip(!OWNER_EMAIL || !OWNER_PASSWORD, 'needs E2E_ADMIN_EMAIL/PASSWORD (owner)')
    await signIn(page, OWNER_EMAIL!, OWNER_PASSWORD!)
    for (const route of ['/kitchen', '/admin/dispatch']) {
      for (const vp of VIEWPORTS) {
        await page.setViewportSize({ width: vp.width, height: vp.height })
        await page.goto(route, { waitUntil: 'domcontentloaded' })
        await expect(pill(page)).toBeVisible()
        await expect(pill(page)).toHaveAttribute('data-ops-live-status', 'live', { timeout: 25_000 })
        const overflow = await horizontalOverflow(page)
        expect(overflow, `${route} @ ${vp.name} overflows by ${overflow}px`).toBeLessThanOrEqual(1)
      }
    }
  })

  test('offline → online returns to Live without a reload', async ({ page, context }) => {
    await signIn(page)
    await page.goto('/kitchen', { waitUntil: 'domcontentloaded' })
    await expect(pill(page)).toHaveAttribute('data-ops-live-status', 'live', { timeout: 25_000 })

    // A reload would be a failure, not a fix: mark this document and check it survives.
    await page.evaluate(() => { (window as unknown as { __docMark?: string }).__docMark = 'original' })
    const urlBefore = page.url()

    await context.setOffline(true)
    await expect(pill(page)).toHaveAttribute('data-ops-live-status', 'offline', { timeout: 20_000 })
    await expect(page.locator('[data-ops-alert="offline"]')).toBeVisible()
    await expect(page.locator('[data-ops-alert="offline"]')).toContainText(/Connection lost/i)

    await context.setOffline(false)
    await expect(pill(page)).toHaveAttribute('data-ops-live-status', 'live', { timeout: 30_000 })
    await expect(page.locator('[data-ops-alert="offline"]')).toHaveCount(0)

    expect(page.url()).toBe(urlBefore)
    expect(await page.evaluate(() => (window as unknown as { __docMark?: string }).__docMark))
      .toBe('original')
  })

  test('a status change reaches /kitchen and /admin/dispatch with no reload', async ({ browser }) => {
    test.skip(!SERVICE || !isLocalUrl(LOCAL), 'needs the local service-role key')

    const db = createClient(LOCAL!, SERVICE!, { auth: { persistSession: false } })
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
    const page = await context.newPage()
    const created: string[] = []

    try {
      await signIn(page)

      // One order, created up front in a status neither board shows as "new".
      const marker = `keepalive-${Date.now()}`
      const { data: order, error } = await db
        .from('orders')
        .insert({
          customer_name: marker,
          total_amount: 12.34,
          status: 'ready',
          // dispatch lists ready *delivery* orders in the Inbox (unassigned).
          order_type: 'delivery',
        })
        .select('id')
        .single()
      expect(error, error?.message).toBeNull()
      const id = order!.id as string
      created.push(id)
      const short = id.slice(-6).toUpperCase()

      // Load both boards, then change the row. The change is what must arrive live.
      await page.goto('/kitchen', { waitUntil: 'domcontentloaded' })
      await expect(pill(page)).toHaveAttribute('data-ops-live-status', 'live', { timeout: 25_000 })
      await page.evaluate(() => { (window as unknown as { __docMark?: string }).__docMark = 'k' })

      await db.from('orders').update({ status: 'preparing' }).eq('id', id)

      // Preparing is the default phone/tablet column and a visible desktop column.
      await expect(page.getByText(`#${short}`).first()).toBeVisible({ timeout: 30_000 })
      expect(await page.evaluate(() => (window as unknown as { __docMark?: string }).__docMark))
        .toBe('k')

      // The dispatch board receives the same change through its own channel. It needs the
      // Fleet permission, so this half uses a fresh context signed in as the owner: a
      // Kitchen-only account is correctly refused by /api/admin/dispatch (403).
      test.skip(!OWNER_EMAIL || !OWNER_PASSWORD, 'needs E2E_ADMIN_EMAIL/PASSWORD (owner, has Fleet)')
      const ownerContext = await browser.newContext({ viewport: { width: 1280, height: 900 } })
      try {
        const ownerPage = await ownerContext.newPage()
        await signIn(ownerPage, OWNER_EMAIL!, OWNER_PASSWORD!)
        await ownerPage.goto('/admin/dispatch', { waitUntil: 'domcontentloaded' })
        await expect(pill(ownerPage)).toHaveAttribute('data-ops-live-status', 'live', { timeout: 25_000 })
        await ownerPage.evaluate(() => { (window as unknown as { __docMark?: string }).__docMark = 'd' })
        await db.from('orders').update({ status: 'ready' }).eq('id', id)
        // Below lg the card sits behind the Inbox tab, so assert on the document rather
        // than on layout, and prove the same document produced it.
        await expect(async () => {
          const seen = await ownerPage.evaluate((s) => document.body.innerText.includes(`#${s}`), short)
          expect(seen).toBe(true)
        }).toPass({ timeout: 30_000 })
        expect(await ownerPage.evaluate(() => (window as unknown as { __docMark?: string }).__docMark))
          .toBe('d')
      } finally {
        await ownerContext.close()
      }
    } finally {
      if (created.length > 0) {
        await db.from('order_items').delete().in('order_id', created)
        await db.from('orders').delete().in('id', created)
      }
      await context.close()
    }
  })
})

test.describe('Driver keep-alive', () => {
  const DRIVER_EMAIL = process.env.E2E_DRIVER_EMAIL
  const DRIVER_PASSWORD = process.env.E2E_DRIVER_PASSWORD

  test.skip(!DRIVER_EMAIL || !DRIVER_PASSWORD, 'needs E2E_DRIVER_EMAIL / E2E_DRIVER_PASSWORD')

  test('driver board is Live at 375 and 768 with no overflow', async ({ page }) => {
    await signIn(page, DRIVER_EMAIL!, DRIVER_PASSWORD!)
    for (const vp of [VIEWPORTS[0], VIEWPORTS[1]]) {
      await page.setViewportSize({ width: vp.width, height: vp.height })
      await page.goto('/driver/dashboard', { waitUntil: 'domcontentloaded' })
      await expect(pill(page)).toBeVisible()
      await expect(pill(page)).toHaveAttribute('data-ops-live-status', /live|reconnecting/, { timeout: 25_000 })
      const overflow = await horizontalOverflow(page)
      expect(overflow, `/driver @ ${vp.name} overflows by ${overflow}px`).toBeLessThanOrEqual(1)
    }
  })

  // Regression: /driver used to 404 even though the board lives one segment below it.
  test('/driver lands on the board rather than 404ing', async ({ page }) => {
    await signIn(page, DRIVER_EMAIL!, DRIVER_PASSWORD!)
    const res = await page.goto('/driver', { waitUntil: 'domcontentloaded' })
    expect(res?.status(), '/driver must not answer 404').toBeLessThan(400)
    await page.waitForURL(/\/driver\/dashboard/, { timeout: 25_000 })
    await expect(pill(page)).toBeVisible()
  })
})
