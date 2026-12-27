import { test, expect, type Page } from '@playwright/test'

/**
 * Marketing Overview, the visitor counter behind it, and the Reports pages, against the local stack with
 * nothing stubbed. Needs a local staff login with Marketing and Reports access.
 */
const EMAIL = process.env.E2E_ADMIN_EMAIL
const PASSWORD = process.env.E2E_ADMIN_PASSWORD
// Headless Chrome names itself in its user agent, and the counter leaves bots out.
const BROWSER = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'

async function signIn(page: Page) {
  await page.goto('/sign-in')
  await page.getByLabel(/email/i).first().fill(EMAIL!)
  await page.getByLabel(/password/i).first().fill(PASSWORD!)
  await page.getByRole('button', { name: /sign in/i }).first().click()
  await page.waitForURL((url) => !url.pathname.startsWith('/sign-in'))
}
async function expectNoOverflow(page: Page) {
  const [scroll, client] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth])
  expect(scroll, `no horizontal scroll on ${page.url()}`).toBeLessThanOrEqual(client)
}
const viewsThisMonth = async (page: Page) => {
  await page.goto('/admin/marketing/overview')
  const card = page.locator('section', { has: page.getByRole('heading', { name: 'This month', exact: true }) })
  const text = await card.locator('div', { has: page.getByText('Page views', { exact: true }) }).last().locator('dd').innerText()
  return Number(text.replace(/,/g, ''))
}

test.describe('Marketing Overview', () => {
  test.skip(!EMAIL || !PASSWORD, 'needs E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD')

  test('counts a customer once per page, and not a customer who declined', async ({ page, browser }, info) => {
    test.skip(info.project.name !== 'desktop', 'the same at every width')
    await signIn(page)
    const before = await viewsThisMonth(page)

    const customer = await browser.newContext({ userAgent: BROWSER })
    const shop = await customer.newPage()
    const sent: string[] = []
    shop.on('request', (r) => { if (r.url().endsWith('/api/visit')) sent.push(new URL(r.url()).pathname) })
    for (const path of ['/about', '/contact']) {
      const counted = shop.waitForResponse((r) => r.url().endsWith('/api/visit'))
      await shop.goto(path)
      expect((await counted).status()).toBe(204)
      await shop.waitForLoadState('networkidle')
    }
    expect(sent, 'one per page').toHaveLength(2)
    expect((await customer.cookies()).length, 'the counter sets no cookie').toBe(0)

    await shop.evaluate(() => localStorage.setItem('ct-consent-v1', 'denied'))
    await shop.goto('/about', { waitUntil: 'load' })
    await shop.waitForLoadState('networkidle')
    expect(sent, 'nothing sent after declining').toHaveLength(2)
    await customer.close()

    // Other tests signing in at the same moment are counted too, so this is a minimum.
    expect(await viewsThisMonth(page)).toBeGreaterThanOrEqual(before + 2)
  })

  test('shows every panel, switches the trend, and fits the screen', async ({ page }) => {
    await signIn(page)
    await page.goto('/admin/marketing/overview')
    for (const name of ['Today', 'This week', 'This month', 'Site traffic', 'Campaigns and channels', 'Search and AI visibility']) {
      await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
    }
    await expect(page.getByText(/technical checks passed/)).toBeVisible()
    await expect(page.getByText('could not be loaded')).toHaveCount(0)
    for (const [name, range] of [['Weekly', 'last 12 weeks'], ['Monthly', 'last 12 months'], ['Daily', 'last 30 days']]) {
      await page.getByRole('link', { name, exact: true }).click()
      await expect(page.getByText(`Visitors, ${range}.`)).toBeVisible()
      await expectNoOverflow(page)
    }
    await page.getByText('Show as a table').click()
    await expect(page.getByRole('columnheader', { name: 'Page views' })).toBeVisible()
    await expectNoOverflow(page)
    if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/overview-${page.viewportSize()!.width}.png`, fullPage: true })
  })

  test('every report, the builder and expenses load and fit the screen', async ({ page }) => {
    await signIn(page)
    await page.goto('/admin/reports')
    // Day End, the first tab, always covers one day.
    await page.getByRole('tab', { name: 'Sales & VAT' }).click()
    await page.getByRole('button', { name: 'Monthly' }).click()
    for (const [tab, title] of [
      ['Sales & VAT', 'Discounts by source'], ['Profit & Loss', 'Profit & loss statement'], ['Refunds', 'Refund audit trail'], ['Stripe', 'Order-level reconciliation'],
      ['Offers & Deals', 'Per-deal performance'], ['Vouchers', 'Voucher orders compared'], ['Loyalty', 'Point movements in this period'], ['Drivers', 'Per-driver breakdown'],
    ]) {
      await page.getByRole('tab', { name: tab, exact: true }).click()
      await expect(page.getByText(title, { exact: true }).locator('visible=true').first()).toBeVisible()
      await expectNoOverflow(page)
      if (process.env.E2E_SHOTS && /Sales|Vouchers|Deals|Loyalty/.test(tab)) await page.screenshot({ path: `${process.env.E2E_SHOTS}/report-${tab.replace(/\W+/g, '')}-${page.viewportSize()!.width}.png` })
    }
    for (const path of ['/admin/reports/builder', '/admin/reports/expenses']) {
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await page.waitForLoadState('networkidle')
      await expectNoOverflow(page)
    }
    await expect(page.getByText(/Net ex-VAT expenses|Cost in Profit & Loss/)).toBeVisible()
  })
})
