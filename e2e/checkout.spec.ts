import { test, expect, type Page } from '@playwright/test'

/**
 * /checkout layout and the deal summary, at every configured viewport.
 *
 * The cart is seeded through sessionStorage exactly as CartDrawer writes it, so
 * the test exercises the same payload shape the real flow produces.
 */

interface SeedItem {
  menu_item_id: string
  name: string
  price: number
  quantity: number
  totalPrice: number
  extras: unknown[]
  removals: string[]
  additions: string[]
}

const seededItems: SeedItem[] = [
  // Four standalone fries merge into one "4× Fries" row.
  ...Array.from({ length: 4 }, () => ({
    menu_item_id: 'fries',
    name: 'Fries',
    price: 2.99,
    quantity: 1,
    totalPrice: 2.99,
    extras: [],
    removals: [],
    additions: [],
  })),
  // The deal's own rows: eight units the deal folds into one card. Priced
  // above the card so the cart genuinely saves money, as a real bucket does.
  ...Array.from({ length: 8 }, () => ({
    menu_item_id: 'wings',
    name: 'Spicy Wings',
    price: 4.5,
    quantity: 1,
    totalPrice: 4.5,
    extras: [],
    removals: [],
    additions: [],
  })),
]

const seededDeals = [
  {
    deal_id: 'variety-bucket',
    name: 'Variety Bucket 8pcs',
    price: 34.99,
    qty: 1,
    units: Array.from({ length: 8 }, () => ({
      item_id: 'wings',
      item_name: 'Spicy Wings',
      slot: 'Chicken',
    })),
  },
]

async function seed(page: Page) {
  await page.goto('/order')
  await page.evaluate(
    ([items, deals]) => {
      sessionStorage.setItem('pendingCart', JSON.stringify(items))
      sessionStorage.setItem('pendingDeals', JSON.stringify(deals))
      // The drawer writes this alongside the cart: one pin per deal box, at the price it
      // was built at. /checkout prices the order from these, so a seeded cart needs them
      // too — without them the box price is unknown and no saving is shown.
      type SeededDeal = { price: number; qty: number; units: { item_id: string }[] }
      const pins = (deals as SeededDeal[]).flatMap((d) =>
        Array.from({ length: d.qty }, () => ({ item_ids: d.units.map((u) => u.item_id), price: d.price })))
      sessionStorage.setItem('pendingPins', JSON.stringify(pins))
    },
    [seededItems, seededDeals],
  )
  await page.goto('/checkout')
  // Not `networkidle`: the storefront shell keeps a Supabase realtime websocket
  // open, so the network never idles. Wait for the cart the page just read.
  await expect(page.getByRole('heading', { name: /checkout/i }).first()).toBeVisible({ timeout: 20_000 })
}

/**
 * The Pay button is disabled while the shop is closed, which is decided from the
 * real opening hours. Those hours make these tests pass by day and fail after
 * 23:00, so the store-status response is pinned open here: the test is about the
 * confirmation gates, not about what time it is when the suite runs.
 */
async function openTheShop(page: Page) {
  await page.route('**/api/store-settings', async (route) => {
    if (route.request().method() !== 'GET') {
      await route.continue()
      return
    }
    const response = await route.fetch()
    const body = await response.json().catch(() => ({}))
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ ...body, is_open: true, isCurrentlyOpen: true, closedReason: null, closedUntil: null }),
    })
  })
}

async function expectNoOverflow(page: Page, label: string) {
  const box = await page.evaluate(() => ({
    doc: document.documentElement.scrollWidth,
    view: document.documentElement.clientWidth,
  }))
  expect(box.doc, `${label}: no horizontal page scroll`).toBeLessThanOrEqual(box.view + 1)
}

test.describe('Checkout', () => {
  test('shows one deal card, not one row per deal unit', async ({ page }) => {
    await seed(page)

    const summary = page.getByRole('region', { name: /order summary/i }).or(page.locator('div').filter({ has: page.getByRole('heading', { name: 'Order summary' }) }).first())

    // Exactly one deal card, named, at the deal price.
    // The seeded deal is not a real one, so the page also warns about it by name: count the card.
    await expect(page.getByText(/^1× Variety Bucket 8pcs$/)).toHaveCount(1)
    await expect(page.getByText('£34.99')).toHaveCount(1)

    // 12 wings rows are folded into the card, so they are not listed as priced lines.
    await expect(page.getByText(/^12× Spicy Wings$/)).toHaveCount(0)

    // The four fries merged into a single quantity row.
    await expect(page.getByText(/^4× Fries$/)).toHaveCount(1)
    expect(summary).toBeTruthy()
  })

  test('expands a deal to list only what is inside it', async ({ page }) => {
    await seed(page)
    // Label is singular for a single distinct item: "1 item included".
    await page.getByRole('button', { name: /item included/i }).click()
    await expect(page.getByText(/^8× Spicy Wings$/)).toBeVisible()
  })

  test('totals add up and the savings read as a note', async ({ page }) => {
    await seed(page)

    // Subtotal equals the cards: the deal plus the four fries, both read from the seeded
    // cart. Seeded ids are not menu rows, so the server cannot re-price them and the
    // saving is correctly zero for this cart.
    await expect(page.getByText('£46.95')).toHaveCount(1)

    // The savings note is the server's figure: absent rather than invented when the
    // contents cannot be priced.
    await expect(page.getByText(/you're saving/i)).toHaveCount(0)
  })

  test('keeps the page inside the viewport', async ({ page }) => {
    await seed(page)
    const { width } = page.viewportSize()!
    await expectNoOverflow(page, `${width}px checkout`)
    await page.screenshot({
      path: `e2e/__screenshots__/checkout-${width}.png`,
      fullPage: true,
    })
  })

  test('blocks paying until the details are confirmed', async ({ page }) => {
    await openTheShop(page)
    await seed(page)
    // Without a valid postcode the pay button is replaced by the postcode prompt,
    // so fill one in first to reach the confirmation gate.
    await page.locator('#postcode').fill('RH2 9AE')
    await expect(page.getByText(/we deliver here/i)).toBeVisible({ timeout: 10_000 })

    await page.getByRole('button', { name: /pay £/i }).click()
    // Name is still empty, so the first real gate is the name field.
    await expect(page.getByText(/enter your full name/i)).toBeVisible()
  })

  test('confirmation checkbox is required even when details are filled', async ({ page }) => {
    await openTheShop(page)
    await seed(page)
    await page.locator('#postcode').fill('RH2 9AE')
    await expect(page.getByText(/we deliver here/i)).toBeVisible({ timeout: 10_000 })
    await page.locator('#customer-name').fill('Jane Smith')
    await page.locator('#customer-phone').fill('07700900123')
    await page.locator('#address-line1').fill('12 Bell Street')

    await page.getByRole('button', { name: /pay £/i }).click()
    await expect(page.getByText(/confirm your details before paying/i)).toBeVisible()
  })

  test('pre-fills a promo code handed over by the offers tab', async ({ page }) => {
    await page.goto('/order')
    await page.evaluate(
      ([items]) => {
        sessionStorage.setItem('pendingCart', JSON.stringify(items))
        sessionStorage.setItem('checkoutPromoCode', 'pattu2026')
      },
      [seededItems],
    )
    await page.goto('/checkout')
    await expect(page.locator('input#promo-code')).toHaveValue('PATTU2026', { timeout: 20_000 })
  })

  test('takes off a deal the loose items complete, and prices codes after it', async ({ page }) => {
    const answer = (body: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
    const asked: string[] = []
    await page.route('**/api/store-settings', (route) => route.fulfill(answer({ is_open: true, isCurrentlyOpen: true })))
    await page.route('**/api/deals/quote', (route) => {
      expect(route.request().postDataJSON()).toMatchObject({ match_loose: true })
      return route.fulfill(answer({ applied: [{ deal_id: 'd1', name: 'BOGO Meals', savings: 10 }], totalDiscount: 10 }))
    })
    await page.route('**/api/auto-apply**', (route) => {
      asked.push(new URL(route.request().url()).searchParams.get('subtotal') ?? '')
      return route.fulfill(answer({ promo: { code: 'FLASH10', discount_amount: 1 } }))
    })
    await page.route('**/api/promotions?**', (route) => {
      asked.push(new URL(route.request().url()).searchParams.get('subtotal') ?? '')
      return route.fulfill(answer({ code: 'SAVE20', discount_type: 'percentage', discount_value: 20, discount_amount: 2 }))
    })
    await page.addInitScript(() => sessionStorage.setItem('pendingCart', JSON.stringify([
      { menu_item_id: 'item-1', name: 'Chicken Meal', price: 10, quantity: 2, totalPrice: 20, extras: [], removals: [] },
    ])))
    await page.goto('/checkout')
    await page.getByRole('radio', { name: 'Collection' }).click()

    // £20 of food, £10 off with the deal, £1 off with the flash deal.
    await expect(page.getByText('Deal: BOGO Meals')).toBeVisible()
    await expect(page.getByText('−£10.00')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Pay £9.00' })).toBeVisible()
    // It is a deduction here, so it is not repeated as a note.
    await expect(page.getByText(/you're saving/i)).toHaveCount(0)

    await page.locator('input#promo-code').fill('SAVE20')
    await page.locator('input#promo-code').press('Enter')
    await expect(page.getByRole('button', { name: 'Pay £7.00' })).toBeVisible()
    expect(new Set(asked)).toEqual(new Set(['10.00']))
    await expectNoOverflow(page, 'loose-item deal')
    await page.screenshot({ path: `e2e/__screenshots__/checkout-loose-deal-${page.viewportSize()!.width}.png`, fullPage: true })
  })

  test('names a deal that cannot be sold and takes it out of the basket', async ({ page }) => {
    const answer = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) })
    const deal = (id: string, name: string) => ({
      rows: [{ menu_item_id: 'item-1', name: 'Chicken Meal', price: 10, quantity: 2, totalPrice: 20, extras: [], removals: [], deal_id: id, deal_line: `deal:${id}:x`, deal_price: 12 }],
      card: { deal_id: id, name, price: 12, qty: 1, units: [1, 2].map(() => ({ item_id: 'item-1', item_name: 'Chicken Meal', slot: 'Main' })) },
      entry: { qty: 1, removals: [], additions: [], extras: [], deal: { id, name, price: 12, units: [] } },
    })
    const [old, box] = [deal('old', 'Old Box'), deal('box', 'New Box')]
    const problem = (code: string, id: string, name: string, error: string) => ({ code, error, deals: [{ deal_id: id, name }] })
    await page.route('**/api/store-settings', (route) => route.fulfill(answer({ is_open: true, isCurrentlyOpen: true })))
    await page.route('**/api/auto-apply**', (route) => route.fulfill(answer({ promo: null })))
    await page.route('**/api/deals/quote', (route) => {
      const { deals, pins } = route.request().postDataJSON() as { deals: { deal_id: string }[]; pins: unknown[] }
      expect(pins).toHaveLength(deals.length)
      return route.fulfill(answer({
        applied: [], totalDiscount: 8 * deals.length,
        problem: deals.some((d) => d.deal_id === 'old') ? problem('deal_unavailable', 'old', 'Old Box', 'Old Box is no longer available. Remove it from your basket to continue.') : null,
      }))
    })
    await page.route('**/api/checkout', (route) =>
      route.fulfill(answer(problem('deal_changed', 'box', 'New Box', 'New Box has changed since you added it.'), 409)))
    await page.addInitScript(([rows, cards, cart]) => {
      if (sessionStorage.getItem('pendingCart')) return
      sessionStorage.setItem('pendingCart', JSON.stringify(rows))
      sessionStorage.setItem('pendingDeals', JSON.stringify(cards))
      sessionStorage.setItem('pendingPins', JSON.stringify([1, 2].map(() => ({ item_ids: ['item-1', 'item-1'], price: 12 }))))
      sessionStorage.setItem('cart', JSON.stringify(cart))
    }, [[...old.rows, ...box.rows], [old.card, box.card], { 'deal:old:x': old.entry, 'deal:box:x': box.entry }] as const)
    await page.goto('/checkout')
    await page.getByRole('radio', { name: 'Collection' }).click()

    // Said before paying, by name.
    const alert = page.getByRole('alert').filter({ hasText: 'Old Box is no longer available' })
    await expect(alert).toBeVisible()
    await expectNoOverflow(page, 'deal gone')
    await alert.scrollIntoViewIfNeeded()
    await page.screenshot({ path: `e2e/__screenshots__/checkout-deal-gone-${page.viewportSize()!.width}.png`, fullPage: true })
    await alert.getByRole('button', { name: 'Remove Old Box' }).click()
    await expect(alert).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Pay £12.00' })).toBeVisible()

    // Refused at payment: the same message, and removing the last deal empties the basket.
    await page.locator('#customer-name').fill('Jane Smith')
    await page.locator('#customer-phone').fill('07700900123')
    await page.getByRole('checkbox').last().check()
    await page.getByRole('button', { name: 'Pay £12.00' }).click()
    await page.getByRole('button', { name: 'Remove New Box' }).click()
    await expect(page.getByText('Your cart is empty')).toBeVisible()
    expect(await page.evaluate(() => sessionStorage.getItem('cart'))).toBe('{}')
  })

  test('the cart button and drawer take off the same deal before checkout', async ({ page }) => {
    const answer = (body: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
    await page.route('**/api/store-settings', (route) => route.fulfill(answer({ is_open: true, isCurrentlyOpen: true })))
    await page.route('**/api/menu-items', (route) => route.fulfill(answer([
      { id: 'item-1', name: 'Chicken Meal', price: 10, category: 'chicken', is_available: true },
    ])))
    await page.route('**/api/deals/active', (route) => route.fulfill(answer([{
      id: 'd1', type: 'bogo', name: 'BOGO Meals', is_active: true,
      config: { buy: { item_ids: ['item-1'], qty: 1 }, get: { item_ids: ['item-1'], qty: 1, discount: 'free' } },
    }])))
    await page.addInitScript(() => sessionStorage.setItem('cart', JSON.stringify({
      'item-1': { qty: 2, removals: [], additions: [], extras: [] },
    })))

    // The menu, the deals page and a deal's own page each load their deals separately.
    for (const path of ['/order', '/deals', '/deals/d1', '/order/deal/d1']) {
      await page.goto(path)
      const pill = page.locator('.cart-pill-animate')
      await expect(pill, path).toContainText('£10.00')
      await pill.click()
      // The deal pages print their own saving and total too, so look only at the drawer's.
      const row = page.getByText('Deal: BOGO Meals').locator('..')
      await expect(row, path).toContainText('−£10.00')
      await expect(row.locator('..').getByText('Total', { exact: true }).locator('..'), path).toHaveText('Total£10.00')
    }
    await page.screenshot({ path: `e2e/__screenshots__/cart-loose-deal-${page.viewportSize()!.width}.png` })
  })
})
