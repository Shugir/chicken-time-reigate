import { test, expect, type Page } from '@playwright/test'

/**
 * Delivery / Collection on the storefront in each of the shop's four order modes, and the
 * Deals | Menu tabs in the phone and tablet header.
 *
 * Customer tests answer /api/store-settings themselves, so they do not depend on opening hours.
 * The last test changes the real setting as a signed-in owner and puts it back afterwards.
 */

const EMAIL = process.env.E2E_ADMIN_EMAIL
const PASSWORD = process.env.E2E_ADMIN_PASSWORD
const PAUSED = 'Online ordering is paused right now'

type Mode = 'both' | 'delivery_only' | 'collection_only' | 'disabled'

async function shopIn(page: Page, mode: () => Mode) {
  await page.route('**/api/store-settings', (route) => {
    const open = mode() !== 'disabled'
    return route.fulfill({ json: {
      order_mode: mode(), is_accepting_orders: open, is_open: open, isCurrentlyOpen: open,
      closedReason: open ? '' : PAUSED, closedUntil: null, prep_time_minutes: 25,
    } })
  })
}

async function seedCheckout(page: Page) {
  await page.addInitScript(() => {
    sessionStorage.setItem('pendingCart', JSON.stringify([
      { menu_item_id: 'item-1', name: 'Chicken Meal', price: 10, quantity: 2, totalPrice: 20, extras: [], removals: [] },
    ]))
    sessionStorage.setItem('cart', JSON.stringify({
      'deal:d1:[]': { qty: 1, removals: [], additions: [], extras: [], deal: { id: 'd1', name: 'Test Bucket', price: 20, units: [] } },
    }))
  })
  await page.route('**/api/deals/quote', (route) => route.fulfill({ json: { applied: [], totalDiscount: 0 } }))
}

async function expectNoOverflow(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(over, 'no sideways page scroll').toBeLessThanOrEqual(1)
}

const shot = (page: Page, name: string) =>
  page.screenshot({ path: `e2e/__screenshots__/order-mode-${name}-${page.viewportSize()!.width}.png` })

test.describe('Delivery / Collection', () => {
  test('both: the choice shows on every ordering page and follows the customer to checkout', async ({ page }) => {
    await shopIn(page, () => 'both')
    await seedCheckout(page)

    await page.goto('/deals')
    const choice = page.getByRole('radiogroup', { name: 'Delivery or collection' })
    await expect(choice.getByRole('radio', { name: 'Delivery' })).toBeChecked()
    await choice.getByRole('radio', { name: 'Collection' }).click()
    await expect(choice.getByRole('radio', { name: 'Collection' })).toBeChecked()
    await expectNoOverflow(page)
    await shot(page, 'both-deals')

    await page.goto('/order')
    await expect(choice.getByRole('radio', { name: 'Collection' })).toBeChecked()
    await expectNoOverflow(page)
    await expect(page.getByText('Collect in store')).toBeVisible()

    // The basket opened from the header used to reset the choice to delivery.
    await page.getByRole('banner').getByRole('button', { name: /cart|basket/i }).click()
    await expect(page.getByRole('heading', { name: 'Your Order' })).toBeVisible()
    await expect(choice).toHaveCount(2)
    await expect(choice.last().getByRole('radio', { name: 'Collection' })).toBeChecked()
    await shot(page, 'both-basket')
    await page.getByRole('button', { name: 'Checkout' }).click()

    await page.waitForURL('**/checkout')
    // Leaving this page empties nothing the test needs: the seeded basket is written on every load.
    await page.goto('/checkout')
    const atCheckout = page.getByRole('radiogroup', { name: 'Collection or delivery' })
    await expect(atCheckout.getByRole('radio', { name: 'Collection' })).toBeChecked()
    await atCheckout.getByRole('radio', { name: 'Delivery' }).click()
    await expect(atCheckout.getByRole('radio', { name: 'Delivery' })).toBeChecked()
    await expectNoOverflow(page)

    await page.goto('/order')
    await expect(choice.getByRole('radio', { name: 'Delivery' })).toBeChecked()
  })

  test('home: no choice on the page, but the basket opened there still has it', async ({ page }) => {
    await shopIn(page, () => 'both')
    await seedCheckout(page)
    const settings = page.waitForResponse('**/api/store-settings')
    await page.goto('/')
    await settings
    const choice = page.getByRole('radiogroup', { name: 'Delivery or collection' })
    await expect(page.getByRole('banner').getByRole('button', { name: /cart, \d+ item/i })).toBeVisible()
    await expect(choice).toHaveCount(0)
    await expectNoOverflow(page)
    await shot(page, 'both-home')

    await page.getByRole('banner').getByRole('button', { name: /cart/i }).click()
    await expect(choice).toHaveCount(1)
    await choice.getByRole('radio', { name: 'Collection' }).click()

    await page.goto('/deals')
    await expect(choice.getByRole('radio', { name: 'Collection' })).toBeChecked()
  })

  for (const [mode, notice, stored, summary] of [
    ['delivery_only', 'Delivery only right now', 'pickup', 'Delivery'],
    ['collection_only', 'Collection only right now', 'delivery', 'Collection'],
  ] as const) {
    test(`${mode}: the page is locked to it, even for a customer who chose the other`, async ({ page }) => {
      await shopIn(page, () => mode)
      await seedCheckout(page)
      await page.addInitScript((m) => sessionStorage.setItem('fulfillment_mode', m), stored)

      const settings = page.waitForResponse('**/api/store-settings')
      await page.goto('/')
      await settings
      await expect(page.getByRole('banner').getByRole('button', { name: /cart, \d+ item/i })).toBeVisible()
      await expect(page.getByText(notice)).toHaveCount(0)

      for (const path of ['/deals', '/order', '/checkout']) {
        await page.goto(path)
        await expect(page.getByText(notice), path).toBeVisible()
        await expect(page.getByRole('radio', { name: /^(Delivery|Collection)$/ }), path).toHaveCount(0)
        await expectNoOverflow(page)
      }
      await shot(page, mode)
      // Collection asks for no address; delivery does.
      await expect(page.locator('#postcode')).toHaveCount(summary === 'Delivery' ? 1 : 0)
    })
  }

  test('disabled: a banner says ordering is paused and paying is blocked', async ({ page }) => {
    await shopIn(page, () => 'disabled')
    await seedCheckout(page)

    for (const path of ['/deals', '/order']) {
      await page.goto(path)
      await expect(page.getByRole('status').filter({ hasText: PAUSED }), path).toBeVisible()
      await expect(page.getByRole('radio', { name: 'Collection' })).toHaveCount(0)
      await expectNoOverflow(page)
    }
    await shot(page, 'disabled-order')
    await page.getByRole('banner').getByRole('button', { name: /cart|basket/i }).click()
    await expect(page.getByRole('button', { name: 'Checkout' })).toBeDisabled()

    await page.goto('/checkout')
    await expect(page.getByRole('status').filter({ hasText: PAUSED })).toBeVisible()
    await expect(page.getByRole('radio', { name: 'Collection' })).toBeDisabled()
    await expect(page.getByRole('button', { name: /^(Pay £|Enter a postcode to pay)/ })).toBeDisabled()
    await expectNoOverflow(page)
    await shot(page, 'disabled-checkout')
  })

  test('a mode changed while checkout is open is explained and applied', async ({ page }) => {
    let mode: Mode = 'both'
    await shopIn(page, () => mode)
    await seedCheckout(page)
    await page.route('**/api/checkout', (route) => route.fulfill({
      status: 400, json: { error: 'Collection is not available right now. Please choose Delivery.', code: 'order_mode' },
    }))
    await page.goto('/checkout')
    await page.getByRole('radio', { name: 'Collection' }).click()
    await page.getByLabel(/name/i).first().fill('Jane Smith')
    await page.locator('#customer-phone').fill('07700 900123')
    await page.getByRole('checkbox', { name: /checked my details/ }).check()
    mode = 'delivery_only'
    await page.getByRole('button', { name: /^(Pay £|Enter a postcode to pay)/ }).click()
    await expect(page.getByText('Collection is not available right now').first()).toBeVisible()
    await expect(page.getByText('Delivery only right now')).toBeVisible()
  })
})

test.describe('Header tabs', () => {
  test('Deals and Menu are one tap away on phones and tablets, and desktop is unchanged', async ({ page }) => {
    await shopIn(page, () => 'both')
    await page.goto('/')
    const tabs = page.getByRole('navigation', { name: 'Deals and menu' })

    if (page.viewportSize()!.width >= 1024) {
      await expect(tabs).toBeHidden()
      const header = page.getByRole('banner').first()
      for (const name of ['Home', 'Deals', 'Menu', 'About', 'Contact']) {
        await expect(header.getByRole('link', { name, exact: true })).toBeVisible()
      }
      return
    }

    await expect(tabs.locator('[aria-current]')).toHaveCount(0)
    for (const [name, path] of [['Deals', '/deals'], ['Menu', '/order']] as const) {
      const tab = tabs.getByRole('link', { name })
      const box = (await tab.boundingBox())!
      expect(box.height).toBeGreaterThanOrEqual(44)
      expect(box.width).toBeGreaterThanOrEqual(44)
      await tab.click()
      await page.waitForURL(`**${path}`)
      await expect(tabs.locator('[aria-current="page"]')).toHaveText(name)
      await expect(page.getByRole('button', { name: 'Open menu' })).toBeVisible()
      await expectNoOverflow(page)
    }

    // The smallest phones still fit the logo, both tabs, the basket and the menu button.
    await page.setViewportSize({ width: 320, height: 640 })
    await expectNoOverflow(page)
    const edge = (await page.getByRole('button', { name: 'Open menu' }).boundingBox())!
    expect(edge.x + edge.width).toBeLessThanOrEqual(320)
    const logo = (await page.getByRole('img', { name: /logo/i }).first().boundingBox())!
    expect(logo.x + logo.width).toBeLessThanOrEqual((await tabs.boundingBox())!.x)
  })
})

test('staff: each order type saves, and checkout enforces it', async ({ page, browser }) => {
  test.skip(!EMAIL || !PASSWORD, 'needs E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD')
  // Fields filled before React has loaded are wiped, so wait for the page to settle.
  await page.goto('/sign-in', { waitUntil: 'networkidle' })
  await page.getByLabel(/email/i).first().fill(EMAIL!)
  await page.getByLabel(/password/i).first().fill(PASSWORD!)
  await page.getByRole('button', { name: /sign in|log in/i }).first().click()
  await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'), { timeout: 30_000 })

  const before = await (await page.request.get('/api/admin/store-settings')).json()
  const guest = await browser.newContext({ baseURL: new URL(page.url()).origin })
  /** An empty basket, so an allowed order type is refused later for another reason and nothing is created. */
  const refused = async (order_type: string) => {
    const res = await guest.request.post('/api/checkout', { data: { items: [], order_type } })
    expect(res.ok()).toBe(false)
    return (await res.json()).code === 'order_mode'
  }
  try {
    await page.goto('/admin/settings')
    for (const [label, mode, delivery, pickup] of [
      ['Delivery Only', 'delivery_only', false, true],
      ['Collection Only', 'collection_only', true, false],
      ['Both Disabled', 'disabled', true, true],
      ['Delivery & Collection', 'both', false, false],
    ] as const) {
      const saved = page.waitForResponse((r) => r.url().includes('/api/admin/store-settings') && r.request().method() === 'PATCH')
      await page.getByRole('radio', { name: label }).click()
      expect((await saved).status(), label).toBe(200)
      await expect(page.getByRole('radio', { name: label })).toBeChecked()
      await expect(page.getByRole('radio', { name: label })).toBeEnabled()
      expect((await (await guest.request.get('/api/store-settings')).json()).order_mode).toBe(mode)
      expect(await refused('delivery'), `${mode}: delivery refused`).toBe(delivery)
      expect(await refused('pickup'), `${mode}: collection refused`).toBe(pickup)
      await expectNoOverflow(page)
      if (mode === 'disabled') await shot(page, 'admin')
    }
  } finally {
    await page.request.patch('/api/admin/store-settings', {
      data: { order_mode: before.order_mode, is_open: before.is_open },
    })
    await guest.close()
  }
})
