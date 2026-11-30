import { test, expect, type Page, type Route } from '@playwright/test'

/**
 * /track and /track/[id] at every configured viewport.
 *
 * The order is served by intercepting /api/track, so the page is tested against
 * the exact JSON the real route returns — with no database seeding and no
 * credentials. A deal order is deliberately included: it is stored as one row per
 * unit at menu price, which is what used to explode into 21 priced lines.
 */

const ORDER_ID = '8f2c1d4e-6a7b-4c3d-9e0f-1a2b3c4d5e6f'

/**
 * The storefront header and footer are always dark, so the page is checked in the
 * dark theme the design is built for. Dark is driven by `prefers-color-scheme`
 * (there is no theme toggle), so it has to be emulated rather than assumed.
 */
test.use({ colorScheme: 'dark' })

interface Row {
  item_name: string | null
  quantity: number
  unit_price: number
  notes?: string | null
}

interface FakeOrder {
  id: string
  status: string
  delivery_status: string | null
  order_type: 'delivery' | 'pickup'
  total_amount: number
  scheduled_for: string | null
  created_at: string
  /** When the kitchen accepted, and why it declined — what /api/track now returns. */
  accepted_at?: string | null
  rejection_reason?: string | null
  customer_name: string
  delivery_address: string | null
  driver_id: string | null
  driver_name: string | null
  order_items: Row[]
}

/** A £25.99 bucket whose parts list at £73: the rows exceed the paid total. */
const dealOrder: FakeOrder = {
  id: ORDER_ID,
  status: 'preparing',
  delivery_status: 'pending',
  order_type: 'delivery',
  total_amount: 25.99,
  scheduled_for: null,
  created_at: new Date(Date.now() - 12 * 60_000).toISOString(),
  customer_name: 'Jane Smith',
  delivery_address: '12 Bell Street\nReigate\nRH2 9AE',
  driver_id: null,
  driver_name: null,
  order_items: [
    ...Array.from({ length: 6 }, () => ({ item_name: 'Chicken Meal', quantity: 1, unit_price: 4.5 })),
    ...Array.from({ length: 6 }, () => ({ item_name: 'Spicy Wings', quantity: 1, unit_price: 3.0 })),
    ...Array.from({ length: 6 }, () => ({ item_name: 'Chicken Strips', quantity: 1, unit_price: 3.5 })),
    ...Array.from({ length: 2 }, () => ({ item_name: 'Fries', quantity: 1, unit_price: 2.5 })),
    { item_name: 'Pepsi 2L', quantity: 1, unit_price: 2.0 },
  ],
}

async function serveOrder(page: Page, order: FakeOrder | null) {
  await page.route('**/api/track**', async (route: Route) => {
    if (!order) {
      await route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'Order not found' }) })
      return
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(order) })
  })
}

async function expectNoOverflow(page: Page, label: string) {
  const box = await page.evaluate(() => ({
    doc: document.documentElement.scrollWidth,
    view: document.documentElement.clientWidth,
  }))
  expect(box.doc, `${label}: no horizontal page scroll`).toBeLessThanOrEqual(box.view + 1)
}

test.describe('Track order', () => {
  test('groups a deal order instead of listing one line per unit', async ({ page }) => {
    await serveOrder(page, dealOrder)
    await page.goto(`/track/${ORDER_ID}`)

    await expect(page.getByRole('heading', { name: /Order\s*#4D5E6F/i })).toBeVisible()

    // 21 stored rows become 5 readable lines.
    for (const line of ['6× Chicken Meal', '6× Spicy Wings', '6× Chicken Strips', '2× Fries', '1× Pepsi 2L']) {
      await expect(page.getByText(line, { exact: true })).toBeVisible()
    }

    // Counted properly: the deal must not appear as 21 separate lines.
    await expect(page.getByText('1× Chicken Meal', { exact: true })).toHaveCount(0)
    await expect(page.getByRole('listitem').filter({ hasText: /^\d+× Chicken Meal$/ })).toHaveCount(1)

    // The header counts lines read, not the 21 exploded rows.
    await expect(page.getByText('5 lines', { exact: true })).toBeVisible()
  })

  test('hides line prices that would sum above the paid total, and explains why', async ({ page }) => {
    await serveOrder(page, dealOrder)
    await page.goto(`/track/${ORDER_ID}`)

    // The honest note, with both real figures.
    await expect(page.getByText('Deal pricing applied')).toBeVisible()
    await expect(page.getByText(/come to £73\.00/)).toBeVisible()
    await expect(page.getByText(/down to £25\.99/)).toBeVisible()

    // Total paid is shown, and no inflated per-line figure leaks in. The figure
    // appears twice on purpose: in the note and as the total.
    await expect(page.getByText('£25.99')).toHaveCount(2)
    await expect(page.getByText('£73.00')).toHaveCount(1)
    await expect(page.getByText('£18.00')).toHaveCount(0)
  })

  test('shows real line prices when the lines do add up', async ({ page }) => {
    await serveOrder(page, {
      ...dealOrder,
      total_amount: 9,
      order_items: [
        { item_name: 'Chicken Meal', quantity: 1, unit_price: 4.5 },
        { item_name: 'Fries', quantity: 1, unit_price: 2.5 },
        { item_name: 'Pepsi 2L', quantity: 1, unit_price: 2.0 },
      ],
    })
    await page.goto(`/track/${ORDER_ID}`)

    await expect(page.getByText('Deal pricing applied')).toHaveCount(0)
    await expect(page.getByText('£4.50')).toBeVisible()
    await expect(page.getByText('£2.50')).toBeVisible()
    await expect(page.getByText('£9.00').first()).toBeVisible()
  })

  test('puts a ready order on step 3, not stuck in the kitchen', async ({ page }) => {
    await serveOrder(page, { ...dealOrder, status: 'ready', delivery_status: 'pending' })
    await page.goto(`/track/${ORDER_ID}`)

    const tracker = page.getByRole('list', { name: /order progress/i })
    const current = tracker.locator('li[aria-current="step"]')
    await expect(current).toContainText('Out for delivery')

    // The kitchen step has been passed, so it is not the current one.
    await expect(tracker.locator('li[aria-current="step"]')).not.toContainText('In the kitchen')
  })

  test('gives a collection order its own ready step', async ({ page }) => {
    await serveOrder(page, {
      ...dealOrder,
      order_type: 'pickup',
      status: 'ready',
      delivery_status: null,
      delivery_address: null,
    })
    await page.goto(`/track/${ORDER_ID}`)

    // The tracker names the collection step; the badge above may repeat the same words.
    await expect(page.getByRole('list', { name: /order progress/i }).getByText('Ready for collection')).toBeVisible()
    await expect(page.getByText('Out for delivery')).toHaveCount(0)
    // The collection destination card, by its own text rather than a heading that a
    // narrow layout can repeat.
    await expect(page.getByText('Collect from the shop')).toBeVisible()
  })

  test('names the driver on the out-for-delivery step', async ({ page }) => {
    await serveOrder(page, {
      ...dealOrder,
      status: 'dispatched',
      delivery_status: 'out_for_delivery',
      driver_id: 'driver-1',
      driver_name: 'Sam',
    })
    await page.goto(`/track/${ORDER_ID}`)

    await expect(page.getByText(/Driver:\s*Sam/)).toBeVisible()
  })

  test('keeps the page inside the viewport', async ({ page }) => {
    await serveOrder(page, dealOrder)
    await page.goto(`/track/${ORDER_ID}`)
    await expect(page.getByRole('heading', { name: /Order\s*#4D5E6F/i })).toBeVisible()

    const { width } = page.viewportSize()!
    await expectNoOverflow(page, `${width}px track`)
    await page.screenshot({ path: `e2e/__screenshots__/track-${width}.png`, fullPage: true })
  })

  test('says so plainly when the order does not exist', async ({ page }) => {
    await serveOrder(page, null)
    await page.goto(`/track/${ORDER_ID}`)

    await expect(page.getByRole('heading', { name: /order not found/i })).toBeVisible()
    await expect(page.getByRole('link', { name: /look up an order/i })).toBeVisible()
  })

  test('lookup form is usable and stays inside the viewport', async ({ page }) => {
    await page.goto('/track')

    await expect(page.getByRole('heading', { name: /track your order/i })).toBeVisible()
    await expect(page.getByLabel('Order ID')).toBeVisible()
    await expect(page.getByLabel('Email address')).toBeVisible()

    // Disabled until both fields carry something, then it is a real button.
    const submit = page.getByRole('button', { name: /track order/i })
    await expect(submit).toBeDisabled()
    await page.getByLabel('Order ID').fill(ORDER_ID)
    await page.getByLabel('Email address').fill('jane@example.com')
    await expect(submit).toBeEnabled()

    const { width } = page.viewportSize()!
    await expectNoOverflow(page, `${width}px lookup`)
    await page.screenshot({ path: `e2e/__screenshots__/track-lookup-${width}.png`, fullPage: true })
  })
})

/**
 * What the kitchen's answer looks like to the customer, at every configured viewport.
 *
 * The kitchen has three answers — still deciding, accepted, declined — and each has to be
 * unmistakable, with no leftover forward milestones that were never going to happen.
 */
test.describe('Track order — kitchen accept / reject visibility', () => {
  test('an order waiting on the kitchen says so, and the hold is not a charge', async ({ page }) => {
    await serveOrder(page, { ...dealOrder, status: 'pending_approval', delivery_status: null })
    await page.goto(`/track/${ORDER_ID}`)

    await expect(page.getByRole('heading', { name: 'Waiting for kitchen to accept' })).toBeVisible()
    await expect(page.getByText(/card hold will only be charged once accepted/i)).toBeVisible()
    // The hero badge uses the same word as the card, not the older "Awaiting acceptance".
    const hero = page.locator('header').filter({ has: page.getByRole('heading', { name: /Order\s*#4D5E6F/i }) })
    await expect(hero.getByText('Waiting', { exact: true })).toBeVisible()

    const tracker = page.getByRole('list', { name: /order progress/i })
    // Received is done; acceptance is the step still to come.
    await expect(tracker.getByText('Order received', { exact: true })).toBeVisible()
    await expect(tracker.locator('li[aria-current="step"]')).toContainText('Order accepted')

    const { width } = page.viewportSize()!
    await expectNoOverflow(page, `${width}px awaiting`)
    await page.screenshot({ path: `e2e/__screenshots__/track-awaiting-${width}.png`, fullPage: true })
  })

  test('an accepted order confirms it and puts the food in the kitchen', async ({ page }) => {
    await serveOrder(page, {
      ...dealOrder,
      status: 'preparing',
      delivery_status: null,
      accepted_at: '2026-11-30T06:22:00.000Z',
    })
    await page.goto(`/track/${ORDER_ID}`)

    await expect(page.getByRole('heading', { name: 'Order accepted — now in the kitchen' })).toBeVisible()

    const tracker = page.getByRole('list', { name: /order progress/i })
    await expect(tracker.getByText('Order received', { exact: true })).toBeVisible()
    await expect(tracker.getByText('Accepted', { exact: true })).toBeVisible()
    await expect(tracker.locator('li[aria-current="step"]')).toContainText('In the kitchen')
    // The acceptance time is shown with tabular figures.
    await expect(page.getByText(/Accepted\s*0?6:22/)).toBeVisible()

    const { width } = page.viewportSize()!
    await expectNoOverflow(page, `${width}px accepted`)
    await page.screenshot({ path: `e2e/__screenshots__/track-accepted-${width}.png`, fullPage: true })
  })

  test('a declined order shows the outcome, the reason and the released payment — and no future steps', async ({ page }) => {
    await serveOrder(page, {
      ...dealOrder,
      status: 'cancelled',
      delivery_status: null,
      rejection_reason: 'Sold out of spicy wings',
    })
    await page.goto(`/track/${ORDER_ID}`)

    await expect(page.getByRole('heading', { name: 'Order declined by the kitchen' })).toBeVisible()
    await expect(page.getByText('Sold out of spicy wings')).toBeVisible()
    await expect(page.getByText(/authorisation has been released — you have not been charged/i)).toBeVisible()

    // The card's own recovery CTA, not the page's navigation link (both say Back to menu).
    const declinedCard = page.getByRole('region', { name: 'Order declined' })
    const recovery = declinedCard.getByRole('link', { name: 'Back to menu' })
    await expect(recovery).toBeVisible()
    await expect(recovery).toHaveAttribute('href', '/order')

    // Badge and card agree: the hero cannot say "Cancelled" over a declined order.
    const hero = page.locator('header').filter({ has: page.getByRole('heading', { name: /Order\s*#4D5E6F/i }) })
    await expect(hero.getByText('Declined', { exact: true })).toBeVisible()
    await expect(page.getByText('Cancelled', { exact: true })).toHaveCount(0)

    // The compact outcome trail, and nothing that pretends the food is still coming.
    const tracker = page.getByRole('list', { name: /order progress/i })
    await expect(tracker.getByText('Order received', { exact: true })).toBeVisible()
    await expect(tracker.getByText('Order declined', { exact: true })).toBeVisible()
    for (const gone of ['In the kitchen', 'Out for delivery', 'Delivered', 'Ready for collection', 'Collected']) {
      await expect(page.getByText(gone, { exact: true })).toHaveCount(0)
    }

    const { width } = page.viewportSize()!
    await expectNoOverflow(page, `${width}px declined`)
    await page.screenshot({ path: `e2e/__screenshots__/track-declined-${width}.png`, fullPage: true })
  })

  test('a declined order with no reason falls back calmly', async ({ page }) => {
    await serveOrder(page, { ...dealOrder, status: 'cancelled', delivery_status: null, rejection_reason: null })
    await page.goto(`/track/${ORDER_ID}`)

    await expect(page.getByText('Reason not given')).toBeVisible()
    await expect(page.getByText(/did not give a reason/i)).toBeVisible()
    await expect(page.getByText(/not been charged/i)).toBeVisible()
  })

  test('a collection order walks the collection milestones, not delivery ones', async ({ page }) => {
    await serveOrder(page, {
      ...dealOrder,
      order_type: 'pickup',
      delivery_address: null,
      status: 'preparing',
      delivery_status: null,
    })
    await page.goto(`/track/${ORDER_ID}`)

    await expect(page.getByText('Ready for collection', { exact: true })).toBeVisible()
    await expect(page.getByText('Collected', { exact: true })).toBeVisible()
    await expect(page.getByText('Out for delivery', { exact: true })).toHaveCount(0)
  })
})
