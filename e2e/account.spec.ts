import { test, expect, type Page } from '@playwright/test'

/**
 * /account hub, at every configured viewport (1440 desktop, 768 tablet,
 * 375 phone). Needs a local customer login: E2E_CUSTOMER_EMAIL /
 * E2E_CUSTOMER_PASSWORD. Without them the suite skips rather than guessing.
 */
const EMAIL = process.env.E2E_CUSTOMER_EMAIL
const PASSWORD = process.env.E2E_CUSTOMER_PASSWORD

const TABS = ['Active', 'History', 'Offers', 'Rewards', 'Profile', 'Account'] as const

async function signIn(page: Page) {
  await page.goto('/sign-in')
  await page.getByLabel(/email/i).first().fill(EMAIL!)
  await page.getByLabel(/password/i).first().fill(PASSWORD!)
  await page.getByRole('button', { name: /sign in/i }).first().click()
  // Not `networkidle`: the signed-in shell keeps a Supabase realtime websocket
  // open, so the network never goes idle and the wait would run to the timeout.
  await page.waitForURL((url) => !url.pathname.startsWith('/sign-in'), { timeout: 20_000 })
}

/** Waits for the account hero, which only renders once the user is resolved. */
async function expectAccountReady(page: Page) {
  await expect(page.getByRole('region', { name: 'Account overview' })).toBeVisible({ timeout: 20_000 })
}

/** No horizontal scroll: the page must never be wider than the viewport. */
async function expectNoOverflow(page: Page, label: string) {
  const box = await page.evaluate(() => ({
    doc: document.documentElement.scrollWidth,
    view: document.documentElement.clientWidth,
  }))
  expect(box.doc, `${label}: no horizontal page scroll`).toBeLessThanOrEqual(box.view + 1)
}

test.describe('Account hub', () => {
  test.skip(!EMAIL || !PASSWORD, 'needs E2E_CUSTOMER_EMAIL / E2E_CUSTOMER_PASSWORD')

  test.beforeEach(async ({ page }) => {
    await signIn(page)
    await page.goto('/account')
    await expectAccountReady(page)
  })

  test('renders the hero with points and sign out', async ({ page }) => {
    const hero = page.getByRole('region', { name: 'Account overview' })
    await expect(hero).toBeVisible()
    await expect(hero.getByRole('progressbar', { name: /loyalty tier/i })).toBeVisible()
    await expect(hero.getByRole('button', { name: /sign out/i })).toBeVisible()
    // The seeded customer holds 1,450 points; a zero here means the wallet is wrong.
    await expect(hero).toContainText('1,450')
    // The old self-drawn bar must be gone: one heading, not two "My Account" bars.
    await expect(page.getByRole('heading', { name: 'My Account' })).toHaveCount(0)
  })

  test('every tab switches and keeps the page inside the viewport', async ({ page }) => {
    const viewport = page.viewportSize()!
    const label = `${viewport.width}px`

    for (const name of TABS) {
      await page.getByRole('tab', { name, exact: false }).first().click()
      // The panel the tab controls must be the visible one.
      const tab = page.getByRole('tab', { name, exact: false }).first()
      await expect(tab).toHaveAttribute('aria-selected', 'true')
      await expectNoOverflow(page, `${label} ${name}`)
      await page.screenshot({
        path: `e2e/__screenshots__/account-${viewport.width}-${name.toLowerCase()}.png`,
        fullPage: true,
      })
    }
  })

  test('deep link opens the rewards tab', async ({ page }) => {
    await page.goto('/account?tab=rewards')
    await expectAccountReady(page)
    await expect(page.getByRole('tab', { name: /rewards/i }).first()).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByRole('region', { name: 'Loyalty tier' })).toBeVisible()
  })

  test('using an offer hands the code to checkout', async ({ page }) => {
    await page.goto('/account?tab=offers')
    await expectAccountReady(page)

    const useButtons = page.getByRole('button', { name: /use at checkout/i })
    const count = await useButtons.count()
    test.skip(count === 0, 'no offers seeded locally')

    // The code is the monospace token at the top of the voucher.
    const firstVoucher = page.getByRole('listitem').filter({ hasText: /use at checkout/i }).first()
    const code = (await firstVoucher.locator('span.font-mono').first().innerText()).trim()
    expect(code.length).toBeGreaterThan(2)

    // Checkout renders the promo field only when there is something to buy, so
    // seed one cart line from the real menu first.
    const menu = await page.request.get('/api/menu-items')
    const items = (await menu.json()) as { id: string; name: string; price: number; is_available?: boolean }[]
    const item = items.find((i) => i.is_available !== false)!
    await page.evaluate(
      ([line]) =>
        sessionStorage.setItem(
          'pendingCart',
          JSON.stringify([
            {
              menu_item_id: line.id,
              name: line.name,
              price: line.price,
              quantity: 1,
              totalPrice: line.price,
              extras: [],
              removals: [],
              additions: [],
            },
          ]),
        ),
      [{ id: item.id, name: item.name, price: Number(item.price) }],
    )

    await firstVoucher.getByRole('button', { name: /use at checkout/i }).click()
    await page.waitForURL(/\/checkout/)

    // Checkout must open with the voucher already filled in.
    await expect(page.locator(`input[value="${code}"]`)).toHaveCount(1)
  })

  test('history search filters the list', async ({ page }) => {
    await page.getByRole('tab', { name: /history/i }).first().click()
    const search = page.getByRole('searchbox', { name: /search your orders/i })
    await search.fill('zzz-no-such-order')
    await expect(page.getByText(/no orders match that search/i)).toBeVisible()
    await search.fill('')
  })

  test('phone tab strip scrolls instead of overflowing', async ({ page }) => {
    const viewport = page.viewportSize()!
    test.skip(viewport.width >= 1024, 'the rail is used from lg up')
    // At 375px six labelled pills cannot fit, so the strip scrolls inside its own
    // box while the page stays free of horizontal scroll. Wider tablets may fit
    // them all, which is fine: only the page overflow assertion must always hold.
    const list = page.getByRole('tablist', { name: 'Account sections' }).last()
    const width = await list.evaluate((el) => el.scrollWidth)
    if (viewport.width <= 400) {
      expect(width, 'phone strip is wider than the viewport and scrolls').toBeGreaterThan(viewport.width - 48)
    }
    await expectNoOverflow(page, `${viewport.width}px tab strip`)
  })
})
