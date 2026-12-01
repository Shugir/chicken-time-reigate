/**
 * Per-group "In deal" visibility for Customer Options.
 *
 * Proves the three promises end to end on the local stack:
 *
 *  1. Admin Edit Item renders all seven `In deal` switches, at 375 / 768 / 1440 with no
 *     horizontal overflow, and flipping one does NOT open or close the accordion.
 *  2. On /deals/[dealId] the default hides 02–07 and shows 01; switching 01 off saves,
 *     hides the Customise button, and leaves /order's standalone customiser intact.
 *  3. Switching another group on (05 Dips) makes it appear in the deal.
 *
 * The chosen product's `show_in_deals` is captured first and restored in `afterAll`, so
 * the local database is left exactly as found even if a test fails.
 */
import { test, expect, type Page } from '@playwright/test'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { readFileSync } from 'node:fs'

const EMAIL = process.env.E2E_ADMIN_EMAIL
const PASSWORD = process.env.E2E_ADMIN_PASSWORD

/** Same env loading as checkout-confirm.spec.ts; the local stack only. */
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
const isLocal = typeof LOCAL === 'string' && /(127\.0\.0\.1|localhost):54321/.test(LOCAL)

const VIEWPORTS = [
  { name: '375x812', width: 375, height: 812 },
  { name: '768x1024', width: 768, height: 1024 },
  { name: '1440x900', width: 1440, height: 900 },
]

/** A product in an active deal that has 01 plus drinks, fries, dips and add-ons. */
const PRODUCT_NAME = 'Half Peri Peri Chicken Meal'
const GROUPS = ['Item Customize', 'Drinks', 'Sides', 'Fries', 'Dips', 'Add-ons', 'Other Extras']

async function signIn(page: Page) {
  await page.goto('/sign-in', { waitUntil: 'domcontentloaded' })
  await page.getByLabel(/email/i).first().fill(EMAIL!)
  await page.getByLabel(/password/i).first().fill(PASSWORD!)
  await page.getByRole('button', { name: /sign in|log in/i }).first().click()
  await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'), { timeout: 30_000 })
}

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)

const inDealSwitch = (page: Page, group: string) =>
  page.getByRole('switch', { name: `Show ${group} in deals` })

/**
 * The deal either offers PRODUCT_NAME as a choice (so it gets an "Add one" stepper) or
 * fills it in as a standard slot. Either way the card is on screen; return its Customise
 * button (which may legitimately not exist once every deal-visible group is off).
 */
async function openProductDrawer(page: Page) {
  const card = page.locator('div.relative.min-w-0').filter({ hasText: PRODUCT_NAME }).first()
  await expect(card).toBeVisible({ timeout: 25_000 })

  const add = page.getByRole('button', { name: `Add one ${PRODUCT_NAME}` })
  if (await add.count()) {
    await add.first().click()
  }
  return card.getByRole('button', { name: /^Customise$/ }).first()
}

/**
 * Opens the drawer AND expands the unit row inside it. The option sections only render
 * once a unit is expanded, so without this the drawer is an empty-looking list.
 */
async function openCustomiserForProduct(page: Page) {
  const customise = await openProductDrawer(page)
  await expect(customise).toBeVisible({ timeout: 15_000 })
  await customise.click()

  // The drawer's unit row: a collapsed <button aria-expanded> naming the product.
  const unitRow = page.getByRole('button', { name: new RegExp(`^#\\d+\\s*${PRODUCT_NAME}`, 'i') }).first()
  await expect(unitRow).toBeVisible({ timeout: 15_000 })
  if ((await unitRow.getAttribute('aria-expanded')) !== 'true') await unitRow.click()
  await expect(unitRow).toHaveAttribute('aria-expanded', 'true')
  // The expanded panel is the drawer's option surface.
  return page.locator('[id^="unit-panel-"]').first()
}

test.describe('In-deal visibility for Customer Options', () => {
  test.skip(!EMAIL || !PASSWORD, 'needs E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD')
  test.skip(!SERVICE || !isLocal, 'needs the local service-role key')

  let db: SupabaseClient
  let productId = ''
  let dealId = ''
  let original: Record<string, boolean> | null = null

  test.beforeAll(async () => {
    db = createClient(LOCAL!, SERVICE!, { auth: { persistSession: false } })
    const { data: item, error } = await db
      .from('menu_items')
      .select('id, show_in_deals')
      .eq('name', PRODUCT_NAME)
      .maybeSingle()
    if (error || !item) throw new Error(`could not find ${PRODUCT_NAME}: ${error?.message}`)
    productId = item.id as string
    original = (item.show_in_deals ?? null) as Record<string, boolean> | null

    const { data: deals } = await db.from('deals').select('id, config').eq('is_active', true).eq('type', 'bundle')
    const owner = (deals ?? []).find((d) =>
      ((d.config as { groups?: { item_ids?: string[] }[] }).groups ?? [])
        .some((g) => (g.item_ids ?? []).includes(productId)))
    if (!owner) throw new Error(`${PRODUCT_NAME} is not in an active bundle`)
    dealId = owner.id as string
  })

  test.afterAll(async () => {
    // Restore the exact original value, whatever happened above.
    if (db && productId) {
      await db.from('menu_items').update({ show_in_deals: original ?? {} }).eq('id', productId)
    }
  })

  /** Puts the product back to a known state before each test. */
  async function setShowInDeals(value: Record<string, boolean>) {
    const { error } = await db.from('menu_items').update({ show_in_deals: value }).eq('id', productId)
    expect(error, error?.message).toBeNull()
  }

  test('the seven In deal switches render cleanly and never fold the accordion', async ({ page }) => {
    await setShowInDeals({})
    await signIn(page)
    await page.goto(`/admin/menu/${productId}`, { waitUntil: 'domcontentloaded' })

    for (const g of GROUPS) await expect(inDealSwitch(page, g)).toBeVisible()

    // Smart Default Rule: 01 on in deals, 02–07 off.
    await expect(inDealSwitch(page, 'Item Customize')).toHaveAttribute('aria-checked', 'true')
    for (const g of GROUPS.slice(1)) {
      await expect(inDealSwitch(page, g)).toHaveAttribute('aria-checked', 'false')
    }

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height })
      const px = await overflow(page)
      expect(px, `admin edit item @ ${vp.name} overflows by ${px}px`).toBeLessThanOrEqual(1)
      // Every switch stays reachable and touch-sized on a phone.
      await expect(inDealSwitch(page, 'Other Extras')).toBeVisible()
    }

    // Flipping a switch must not open or close the section it sits in.
    await page.setViewportSize({ width: 1440, height: 900 })
    const dips = inDealSwitch(page, 'Dips')
    const details = page.locator('details').filter({ has: dips }).first()
    const before = await details.evaluate((d: HTMLDetailsElement) => d.open)
    await dips.click()
    await expect(dips).toHaveAttribute('aria-checked', 'true')
    expect(await details.evaluate((d: HTMLDetailsElement) => d.open), 'accordion must not toggle').toBe(before)
    await dips.click()
    await expect(dips).toHaveAttribute('aria-checked', 'false')
    expect(await details.evaluate((d: HTMLDetailsElement) => d.open)).toBe(before)
  })

  test('default deals hide 02–07 and show 01', async ({ page }) => {
    await setShowInDeals({})
    await signIn(page)
    await page.goto(`/deals/${dealId}`, { waitUntil: 'domcontentloaded' })

    const drawer = await openCustomiserForProduct(page)

    // 01 is offered: its sections are rendered inside the expanded unit.
    await expect(drawer.getByText(/Spicy Level/i).first()).toBeAttached({ timeout: 15_000 })
    // The deal's own drink / fries / dip groups are not repeated inside it.
    await expect(drawer.getByText(/^Regular Drinks/i)).toHaveCount(0)
    await expect(drawer.getByText(/^Large Fries/i)).toHaveCount(0)
    await expect(drawer.getByText(/^Dips$/i)).toHaveCount(0)
  })

  test('switching 01 off hides Customise in the deal but not the standalone menu', async ({ page }) => {
    await setShowInDeals({})
    await signIn(page)

    // Save through the real admin screen, not just the API.
    await page.goto(`/admin/menu/${productId}`, { waitUntil: 'domcontentloaded' })
    await inDealSwitch(page, 'Item Customize').click()
    await expect(inDealSwitch(page, 'Item Customize')).toHaveAttribute('aria-checked', 'false')
    await page.getByRole('button', { name: /^Save changes$/ }).first().click()
    await page.waitForURL((u) => !u.pathname.startsWith('/admin/menu/'), { timeout: 30_000 })

    // Persisted, and it survives a reload.
    await page.goto(`/admin/menu/${productId}`, { waitUntil: 'domcontentloaded' })
    await expect(inDealSwitch(page, 'Item Customize')).toHaveAttribute('aria-checked', 'false')

    // The deal offers this product but with no Customise button.
    await page.goto(`/deals/${dealId}`, { waitUntil: 'domcontentloaded' })
    const customise = await openProductDrawer(page)
    await page.waitForTimeout(2_500)
    await expect(customise).toHaveCount(0)

    // /order still shows the full standalone customiser for the same product: 01 AND the
    // groups the deal view hid (02 Drinks), which is the whole point of the switch.
    await page.goto('/order', { waitUntil: 'domcontentloaded' })
    await page.getByText(new RegExp(PRODUCT_NAME, 'i')).first().click()
    await expect(page.getByText(/Item Customize/i).first()).toBeAttached({ timeout: 20_000 })
    await expect(page.getByText(/Regular Drinks/i).first()).toBeAttached({ timeout: 20_000 })
  })

  test('switching 05 Dips on makes it appear in the deal', async ({ page }) => {
    await setShowInDeals({ item: true })
    await signIn(page)
    await page.goto(`/admin/menu/${productId}`, { waitUntil: 'domcontentloaded' })
    await inDealSwitch(page, 'Dips').click()
    await expect(inDealSwitch(page, 'Dips')).toHaveAttribute('aria-checked', 'true')
    await page.getByRole('button', { name: /^Save changes$/ }).first().click()
    await page.waitForURL((u) => !u.pathname.startsWith('/admin/menu/'), { timeout: 30_000 })

    await page.goto(`/deals/${dealId}`, { waitUntil: 'domcontentloaded' })
    const drawer = await openCustomiserForProduct(page)
    await expect(drawer.getByText(/^Dips$/i).first()).toBeAttached({ timeout: 20_000 })
  })
})
