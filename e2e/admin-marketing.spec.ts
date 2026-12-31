import { test, expect, type Page } from '@playwright/test'

/**
 * Admin Marketing Tools: Social & Tracking (/admin/marketing), SEO, AEO & GEO
 * (/admin/marketing/seo) and the AI Visibility Check audit.
 *
 * /admin is behind the Supabase auth proxy. For a local run we seed the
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
    await page.goto('/admin/marketing/seo', { waitUntil: 'domcontentloaded' })
  })

  test('has the Marketing Tools entry in the sidebar', async ({ page }) => {
    await page.goto('/admin/dashboard', { waitUntil: 'domcontentloaded' })
    const link = page.getByRole('link', { name: /social & tracking/i })
    // The sidebar collapses into a drawer on small screens; the link still exists.
    await expect(link.first()).toBeAttached()
  })

  test('renders the Search & AI, Business and SEO tabs', async ({ page }) => {
    const tabs = page.getByRole('tablist', { name: /marketing settings sections/i })
    await expect(tabs).toBeVisible()

    for (const name of [/search & ai/i, /business & aeo/i, /seo overrides/i]) {
      await expect(page.getByRole('tab', { name })).toBeVisible()
    }
    // Analytics moved to the Pixels card on Social & Tracking.
    await expect(page.getByRole('tab', { name: /analytics/i })).toHaveCount(0)
  })

  test('business tab shows read-only hours and links to Store Settings', async ({ page }) => {
    await page.getByRole('tab', { name: /business & aeo/i }).click()
    await expect(page.getByRole('heading', { name: /business identity/i })).toBeVisible()
    await expect(page.getByRole('heading', { name: /opening hours/i })).toBeVisible()
    await expect(page.getByRole('link', { name: /edit hours in store settings/i })).toBeVisible()

    // Hours must not be editable here: no time input inside the hours card.
    const hoursCard = page.locator('section', { has: page.getByRole('heading', { name: /opening hours/i }) })
    await expect(hoursCard.locator('input[type="time"]')).toHaveCount(0)
  })

  test('Search & AI shows meta tags, GEO profile, crawler switches and the FAQ manager', async ({ page }) => {
    for (const name of [/seo meta tags/i, /local business & geo profile/i, /ai crawlers & \/llms\.txt/i, /aeo faq manager/i]) {
      await expect(page.getByRole('heading', { name })).toBeVisible()
    }
    await expect(page.getByRole('switch', { name: /allow ai search engines/i })).toBeVisible()
    await expect(page.getByRole('button', { name: /add starter takeaway faqs/i })).toBeVisible()
  })

  test('editing a meta title updates the snippet preview and Discard resets it', async ({ page }) => {
    const title = page.locator('#seo_home_title')
    const before = await title.inputValue()
    await title.fill('E2E preview title for New Chicken Time')
    await expect(page.getByRole('figure', { name: /google search result preview/i }).first()).toContainText('E2E preview title')
    await expect(page.getByText(/unsaved changes: 1 setting/i)).toBeVisible()
    await page.getByRole('button', { name: /discard/i }).click()
    await expect(title).toHaveValue(before)
  })

  test('FAQ manager opens and cancels the add form without saving', async ({ page }) => {
    await page.getByRole('button', { name: /^add question$/i }).click()
    await expect(page.locator('#faq-new-q')).toBeVisible()
    await page.getByRole('button', { name: /^cancel$/i }).click()
    await expect(page.locator('#faq-new-q')).toHaveCount(0)
  })

  test('Social & Tracking shows every card and the cookie note', async ({ page }) => {
    await page.goto('/admin/marketing', { waitUntil: 'domcontentloaded' })
    for (const name of [/social media profiles/i, /whatsapp click-to-chat/i, /ad pixels & analytics/i, /ai campaign studio/i, /site-wide default share card/i]) {
      await expect(page.getByRole('heading', { name })).toBeVisible()
    }
    await expect(page.getByText(/scripts only load after a visitor accepts cookies/i)).toBeVisible()
  })

  test('editing a field shows the save bar and Discard resets it', async ({ page }) => {
    await page.goto('/admin/marketing', { waitUntil: 'domcontentloaded' })
    await page.locator('#share').getByRole('button', { name: /^edit$/i }).click()
    const title = page.locator('#og_title')
    const before = await title.inputValue()
    await title.fill(`${before} e2e`)
    await expect(page.getByText(/unsaved changes: 1 setting/i)).toBeVisible()
    await page.getByRole('button', { name: /discard/i }).click()
    await expect(title).toHaveValue(before)
  })

  test('an invalid social link shows an inline error', async ({ page }) => {
    await page.goto('/admin/marketing', { waitUntil: 'domcontentloaded' })
    const field = page.getByLabel('Instagram')
    await field.fill('https://example.com/not-instagram')
    await expect(field).toHaveAttribute('aria-invalid', 'true')
    await page.getByRole('button', { name: /discard/i }).click()
  })

  test('AI Visibility Check runs the live audit and re-runs it', async ({ page }) => {
    await page.goto('/admin/marketing/visibility', { waitUntil: 'domcontentloaded' })
    await expect(page.getByRole('heading', { name: /ai visibility check/i })).toBeVisible()
    await expect(page.getByRole('heading', { name: /\d+ \/ \d+ checks passed/i })).toBeVisible()
    for (const name of [/^seo$/i, /^aeo$/i, /^geo \/ ai$/i, /^social & tracking$/i, /verify externally/i]) {
      await expect(page.getByRole('heading', { name })).toBeVisible()
    }
    const res = page.waitForResponse((r) => r.url().includes('/api/admin/marketing/visibility-audit') && r.status() === 200)
    await page.getByRole('button', { name: /re-run audit/i }).click()
    await res
  })

  test('saving an override persists after reload', async ({ page }) => {
    await page.getByRole('tab', { name: /seo overrides/i }).click()

    const marker = `E2E override ${Date.now()}`
    const titleInput = page.locator('input[placeholder="New Chicken Time | Fried Chicken Delivery in Reigate"]').first()
    await titleInput.fill(marker)
    await page.getByRole('button', { name: /save overrides/i }).click()

    await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible({ timeout: 20_000 })

    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.getByRole('tab', { name: /seo overrides/i }).click()
    await expect(page.locator('input[placeholder="New Chicken Time | Fried Chicken Delivery in Reigate"]').first())
      .toHaveValue(marker)

    // Clean up so the database is left as it was found.
    await page.locator('input[placeholder="New Chicken Time | Fried Chicken Delivery in Reigate"]').first().fill('')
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
      const noOverflow = async (label: string) => {
        const overflow = await page.evaluate(() => ({
          docWidth: document.documentElement.scrollWidth,
          viewWidth: document.documentElement.clientWidth,
        }))
        expect(overflow.docWidth, `${viewport.name} ${label}: no horizontal scroll`).toBeLessThanOrEqual(overflow.viewWidth + 1)
      }

      for (const route of ['/admin/marketing', '/admin/marketing/visibility']) {
        await page.goto(route, { waitUntil: 'domcontentloaded' })
        await noOverflow(route)
        await page.screenshot({
          path: `e2e/__screenshots__/marketing-${viewport.name}-${route.split('/').pop()}.png`,
          fullPage: true,
        })
      }

      await page.goto('/admin/marketing/seo', { waitUntil: 'domcontentloaded' })
      // Every tab must render without horizontal scroll.
      for (const tab of [/search & ai/i, /business & aeo/i, /seo overrides/i]) {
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
