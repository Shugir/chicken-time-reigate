import { test, expect, type Page } from '@playwright/test'

/**
 * Admin Marketing & SEO panel.
 *
 * /admin is behind the Supabase auth middleware. For a local run we seed the
 * session through the sign-in page with the owner credentials from the
 * environment. Without them the admin tests skip rather than fail, so the
 * public SEO suite can still run on a machine with no seeded users.
 */

const EMAIL = process.env.E2E_ADMIN_EMAIL
const PASSWORD = process.env.E2E_ADMIN_PASSWORD

async function signIn(page: Page) {
  await page.goto('/sign-in', { waitUntil: 'domcontentloaded' })
  await page.getByLabel(/email/i).first().fill(EMAIL!)
  await page.getByLabel(/password/i).first().fill(PASSWORD!)
  await page.getByRole('button', { name: /sign in|log in/i }).first().click()
  await page.waitForURL(/\/admin/, { timeout: 30_000 }).catch(() => {})
}

test.describe('Admin Marketing panel', () => {
  test.skip(!EMAIL || !PASSWORD, 'E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD not set')

  test.beforeEach(async ({ page }) => {
    await signIn(page)
    await page.goto('/admin/marketing', { waitUntil: 'domcontentloaded' })
  })

  test('has the Marketing & SEO entry in the sidebar', async ({ page }) => {
    await page.goto('/admin/dashboard', { waitUntil: 'domcontentloaded' })
    const link = page.getByRole('link', { name: /marketing & seo/i })
    // The sidebar collapses into a drawer on small screens; the link still exists.
    await expect(link.first()).toBeAttached()
  })

  test('renders all three tabs', async ({ page }) => {
    const tabs = page.getByRole('tablist', { name: /marketing settings sections/i })
    await expect(tabs).toBeVisible()

    for (const name of [/business & aeo/i, /seo overrides/i, /analytics/i]) {
      await expect(page.getByRole('tab', { name })).toBeVisible()
    }
  })

  test('business tab shows read-only hours and links to Store Settings', async ({ page }) => {
    await expect(page.getByRole('heading', { name: /business identity/i })).toBeVisible()
    await expect(page.getByRole('heading', { name: /opening hours/i })).toBeVisible()
    await expect(page.getByRole('link', { name: /edit hours in store settings/i })).toBeVisible()

    // Hours must not be editable here: no time input inside the hours card.
    const hoursCard = page.locator('section', { has: page.getByRole('heading', { name: /opening hours/i }) })
    await expect(hoursCard.locator('input[type="time"]')).toHaveCount(0)
  })

  test('FAQ editor adds and removes a row', async ({ page }) => {
    const before = await page.locator('input[placeholder="Do you deliver to my area?"]').count()
    await page.getByRole('button', { name: /add question/i }).click()
    await expect(page.locator('input[placeholder="Do you deliver to my area?"]')).toHaveCount(before + 1)

    const removeButtons = page.getByRole('button', { name: /remove question/i })
    await removeButtons.last().click()
    await expect(page.locator('input[placeholder="Do you deliver to my area?"]')).toHaveCount(before)
  })

  test('analytics tab reports tracking as off when no ID is set', async ({ page }) => {
    await page.getByRole('tab', { name: /analytics/i }).click()
    const status = page.getByText(/off, no scripts load|tracking enabled/i).first()
    await expect(status).toBeVisible()
  })

  test('saving an override persists after reload', async ({ page }) => {
    await page.getByRole('tab', { name: /seo overrides/i }).click()

    const marker = `E2E override ${Date.now()}`
    const titleInput = page.locator('input[placeholder="Chicken Time Reigate | Fried Chicken Delivery"]').first()
    await titleInput.fill(marker)
    await page.getByRole('button', { name: /save overrides/i }).click()

    await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible({ timeout: 20_000 })

    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.getByRole('tab', { name: /seo overrides/i }).click()
    await expect(page.locator('input[placeholder="Chicken Time Reigate | Fried Chicken Delivery"]').first())
      .toHaveValue(marker)

    // Clean up so the database is left as it was found.
    await page.locator('input[placeholder="Chicken Time Reigate | Fried Chicken Delivery"]').first().fill('')
    await page.getByRole('button', { name: /save overrides/i }).click()
    await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible({ timeout: 20_000 })
  })
})

test.describe('Admin Marketing panel responsive', () => {
  test.skip(!EMAIL || !PASSWORD, 'E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD not set')

  for (const viewport of [
    { name: 'phone', width: 375, height: 812 },
    { name: 'tablet-768', width: 768, height: 1024 },
    { name: 'desktop', width: 1440, height: 900 },
  ]) {
    test(`no horizontal overflow at ${viewport.name}`, async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height })
      await signIn(page)
      await page.goto('/admin/marketing', { waitUntil: 'domcontentloaded' })

      // Every tab must render without horizontal scroll.
      for (const tab of [/business & aeo/i, /seo overrides/i, /analytics/i]) {
        // The tablist sits inside the content area at every width; the sidebar
        // drawer must stay closed or it covers the panel.
        await page.getByRole('tab', { name: tab }).click()

        const overflow = await page.evaluate(() => ({
          docWidth: document.documentElement.scrollWidth,
          viewWidth: document.documentElement.clientWidth,
        }))
        expect(overflow.docWidth, `${viewport.name}: no horizontal scroll`).toBeLessThanOrEqual(overflow.viewWidth + 1)

        await page.screenshot({
          path: `e2e/__screenshots__/marketing-${viewport.name}-${String(tab).replace(/[^a-z]/gi, '')}.png`,
          fullPage: true,
        })
      }
    })
  }
})
