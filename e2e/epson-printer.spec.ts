import { test, expect, type Page } from '@playwright/test'

/**
 * Printing on the shop's Epson from the kitchen and dispatch boards, and from the admin's
 * orders, receipts, refunds and reports.
 *
 * A stand-in for the printer replaces `navigator.serial`, so this covers everything up to
 * the bytes sent. Only the real tablet and printer can show that Bluetooth itself works.
 * Needs a local staff login; skips without one.
 */

const EMAIL = process.env.E2E_ADMIN_EMAIL
const PASSWORD = process.env.E2E_ADMIN_PASSWORD

const order = (id: string, status: string) => ({
  id, status, total_amount: 7.5, delivery_fee: 0, created_at: new Date().toISOString(),
  customer_name: 'Jane Smith', customer_phone: '01737 000000', delivery_address: '12 Bell Street',
  delivery_postcode: 'RH2 9AE', customer_notes: 'Ring the bell', order_type: 'delivery',
  scheduled_for: null, rejection_reason: null, driver_id: null,
  order_items: [{ id: 'i1', item_name: 'Chicken Meal', quantity: 1, unit_price: 7.5, extras: [], removals: ['Lettuce'], notes: null }],
})
const KITCHEN_ORDER = order('aaaaaaaa-1111-2222-3333-444444abc123', 'preparing')
const READY_ORDER = order('cccccccc-1111-2222-3333-444444fed789', 'ready')
const DISPATCH_ORDER = order('bbbbbbbb-1111-2222-3333-444444def456', 'ready')

const ADMIN_ORDER = {
  ...order('dddddddd-1111-2222-3333-444444aaa111', 'delivered'),
  customer_email: null, delivery_status: 'delivered', promo_code_used: null, discount_applied: 0, applied_deals: null,
  driver_name: 'Dave', stripe_session_id: null,
}
const OTHER_ORDER = { ...ADMIN_ORDER, id: 'eeeeeeee-1111-2222-3333-444444bbb222' }
const REFUND = {
  id: 'r1', order_id: ADMIN_ORDER.id, created_at: '2026-12-10T14:05:00Z', amount_pence: 300, refund_type: 'custom',
  reason: 'Missing item', stripe_refund_id: 're_123', order_ref: '#AAA111', customer_name: 'Jane Smith', customer_phone: null,
}
const REFUND_RECEIPT = {
  storeName: 'New Chicken Time', storeAddress: null, storePhone: null, vat: null, orderRef: '#AAA111',
  stripeRefundId: 're_123', refundedAt: REFUND.created_at, customerName: 'Jane Smith', customerContact: null,
  typeLabel: 'Custom Amount', items: [], reason: 'Missing item', note: null, originalPence: 750, refundedNowPence: 300,
  refundedToDatePence: 300, netPence: 450, issuedBy: 'manager@shop.test',
}
const REPORT = {
  doc: { id: 'day_end', title: 'Day End Report (Z-Report)', kpis: [{ label: 'Net sales', value: 4250, kind: 'money', strong: true }], sections: [], notes: [] },
  store: { name: 'New Chicken Time', address: null, phone: null, vatNumber: null, vatRate: null },
  meta: { rangeLabel: '', generatedAt: '10 Dec 2026, 23:59', preparedBy: 'manager@shop.test', from: '2026-12-10', to: '2026-12-10' },
}

interface FakePrinter { sent: string; paperOut: boolean; browserPrints: number }
type PrinterWindow = Window & { fakePrinter: FakePrinter }

/** Answers status requests as the TM-m30II does, and counts the browser's own prints. */
async function installFakePrinter(page: Page) {
  await page.addInitScript(() => {
    const state = { sent: '', paperOut: false, browserPrints: 0 }
    Object.assign(window, { fakePrinter: state })
    window.print = () => { state.browserPrints++; window.dispatchEvent(new Event('afterprint')) }
    const port: Record<string, unknown> = {
      async open() {
        let out!: ReadableStreamDefaultController<Uint8Array>
        port.readable = new ReadableStream<Uint8Array>({ start(c) { out = c } })
        port.writable = new WritableStream<Uint8Array>({
          write(chunk) {
            const text = String.fromCharCode(...chunk)
            state.sent += text
            if (text.includes('\x10\x04\x02')) out.enqueue(new Uint8Array([0x12]))
            if (text.includes('\x10\x04\x04')) out.enqueue(new Uint8Array([state.paperOut ? 0x72 : 0x12]))
            if (text.includes('\x1dr\x01')) out.enqueue(new Uint8Array([0]))
          },
        })
      },
      async close() {},
    }
    Object.defineProperty(navigator, 'serial', {
      value: {
        // As on the shop tablet, the printer is not listed again after being chosen.
        getPorts: async () => [],
        requestPort: async () => port,
      },
    })
  })
}

const printer = (page: Page) => page.evaluate(() => (window as unknown as PrinterWindow).fakePrinter)
const setPaperOut = (page: Page, out: boolean) =>
  page.evaluate((v) => { (window as unknown as PrinterWindow).fakePrinter.paperOut = v }, out)
const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)

async function setUpPrinter(page: Page) {
  await page.getByRole('button', { name: 'Set Up Printer' }).click()
  const dialog = page.getByRole('dialog', { name: 'Receipt printer' })
  await dialog.getByRole('button', { name: 'Connect printer and print a test' }).click()
  await expect(dialog.getByRole('status')).toContainText('Test slip printed')
  expect(await overflow(page)).toBeLessThanOrEqual(1)
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(page.getByRole('button', { name: 'Epson On' })).toBeVisible()
}

test.describe('Epson receipt printer', () => {
  test.skip(!EMAIL || !PASSWORD, 'needs E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD')

  test.beforeEach(async ({ page }) => {
    await installFakePrinter(page)
    await page.route('**/api/kitchen/orders', (route) => route.fulfill({ json: [KITCHEN_ORDER, READY_ORDER] }))
    await page.route('**/api/admin/dispatch', (route) => route.fulfill({
      json: { unassigned: [DISPATCH_ORDER], drivers: [], returned: [], pickup_ready: [] },
    }))
    await page.goto('/sign-in')
    await page.getByLabel(/email/i).first().fill(EMAIL!)
    await page.getByLabel(/password/i).first().fill(PASSWORD!)
    await page.getByRole('button', { name: /sign in/i }).first().click()
    await page.waitForURL((url) => !url.pathname.startsWith('/sign-in'))
  })

  /** Narrow screens show one column at a time behind a switcher. */
  async function showColumn(page: Page, name: RegExp) {
    if (page.viewportSize()!.width < 1024) await page.getByRole('tab', { name }).click()
  }
  async function openKitchen(page: Page) {
    await page.goto('/kitchen')
    await showColumn(page, /preparing/i)
  }
  const reprint = (page: Page, name: string) =>
    page.getByRole('button', { name }).filter({ visible: true }).first().click()

  test('a device with no Epson set up keeps the browser print window', async ({ page }) => {
    await openKitchen(page)
    await reprint(page, 'Reprint Kitchen')
    await expect.poll(async () => (await printer(page)).browserPrints).toBe(1)
    expect((await printer(page)).sent).toBe('')
  })

  test('Reprint goes to the Epson without the browser print window', async ({ page }) => {
    await openKitchen(page)
    await setUpPrinter(page)
    await reprint(page, 'Reprint Kitchen')
    await expect.poll(async () => (await printer(page)).sent).toContain('KITCHEN TICKET')
    await showColumn(page, /ready/i)
    await reprint(page, 'Reprint Receipt')
    await expect.poll(async () => (await printer(page)).sent).toContain('Thank you for your order!')
    const { sent, browserPrints } = await printer(page)
    expect(sent).toContain('#ABC123')
    expect(sent).toContain('#FED789')
    expect(sent).toContain('*** NO LETTUCE')
    expect(browserPrints).toBe(0)
  })

  test('a failed print says why, and can be retried or sent to the browser', async ({ page }) => {
    await openKitchen(page)
    await setUpPrinter(page)
    await setPaperOut(page, true)
    await reprint(page, 'Reprint Kitchen')
    const failure = page.getByRole('alert').filter({ hasText: 'did not print' })
    await expect(failure).toContainText('Kitchen ticket #ABC123 did not print. The printer is out of paper.')
    expect(await overflow(page)).toBeLessThanOrEqual(1)
    expect((await printer(page)).sent).not.toContain('KITCHEN TICKET')

    await setPaperOut(page, false)
    await failure.getByRole('button', { name: 'Try again' }).click()
    await expect.poll(async () => (await printer(page)).sent).toContain('KITCHEN TICKET')
    await expect(failure).toHaveCount(0)

    await setPaperOut(page, true)
    await reprint(page, 'Reprint Kitchen')
    await failure.getByRole('button', { name: 'Use tablet printing' }).click()
    await expect.poll(async () => (await printer(page)).browserPrints).toBe(1)
    await expect(failure).toHaveCount(0)
  })

  test('a printer that was chosen is kept when its test slip fails', async ({ page }) => {
    await openKitchen(page)
    await setPaperOut(page, true)
    await page.getByRole('button', { name: 'Set Up Printer' }).click()
    const dialog = page.getByRole('dialog', { name: 'Receipt printer' })
    await dialog.getByRole('button', { name: 'Connect printer and print a test' }).click()
    await expect(dialog.getByRole('alert')).toContainText('out of paper')
    await dialog.getByRole('button', { name: 'Close' }).click()

    await setPaperOut(page, false)
    await reprint(page, 'Reprint Kitchen')
    await expect.poll(async () => (await printer(page)).sent).toContain('KITCHEN TICKET')
    expect((await printer(page)).browserPrints).toBe(0)
  })

  test('after reopening the app, connecting once prints every waiting slip', async ({ page }) => {
    await openKitchen(page)
    await setUpPrinter(page)
    await openKitchen(page)
    await reprint(page, 'Reprint Kitchen')
    await reprint(page, 'Reprint Kitchen')
    const connect = page.getByRole('alert').getByRole('button', { name: 'Connect printer' })
    await expect(connect).toHaveCount(2)
    await connect.first().click()
    await expect(connect).toHaveCount(1)
    await connect.first().click()
    await expect(connect).toHaveCount(0)
    await expect.poll(async () => (await printer(page)).sent.split('KITCHEN TICKET').length - 1).toBe(2)
    expect((await printer(page)).browserPrints).toBe(0)
  })

  test('the dispatch board prints its receipts on the Epson too', async ({ page }) => {
    await page.goto('/admin/dispatch')
    await setUpPrinter(page)
    await page.getByRole('button', { name: 'Print receipt' }).filter({ visible: true }).first().click()
    await expect.poll(async () => (await printer(page)).sent).toContain('#DEF456')
    expect((await printer(page)).browserPrints).toBe(0)
    expect(await overflow(page)).toBeLessThanOrEqual(1)
  })

  test.describe('admin screens', () => {
    test.beforeEach(async ({ page }) => {
      const paged = { total: 2, page: 1, pages: 1 }
      await page.route('**/api/admin/receipts?**', (route) => route.fulfill({
        json: route.request().url().includes('kind=refunds')
          ? { refunds: [REFUND], ...paged, summary: { refunded: 3 } }
          : { orders: [ADMIN_ORDER, OTHER_ORDER], ...paged, summary: { revenue: 15 } },
      }))
      await page.route('**/api/admin/orders?**', (route) => route.fulfill({ json: { orders: [ADMIN_ORDER], drivers: [], ...paged } }))
      await page.route('**/api/admin/refunds?**', (route) => route.fulfill({ json: { orders: [], refunds: [], hasMore: false } }))
      await page.route('**/api/admin/refunds/receipt?**', (route) => route.fulfill({ json: { receipt: REFUND_RECEIPT } }))
      await page.route('**/api/admin/reports?**', (route) => route.fulfill({ json: REPORT }))
    })
    const sent = async (page: Page) => (await printer(page)).sent
    const count = async (page: Page, text: string) => (await sent(page)).split(text).length - 1

    test('receipts and refund receipts print on the Epson, once each', async ({ page }) => {
      await page.goto('/admin/receipts')
      await setUpPrinter(page)
      await page.getByRole('button', { name: 'Print receipt', exact: true }).first().click()
      await expect.poll(() => sent(page)).toContain('Thank you for your order!')
      expect(await sent(page)).toContain('Driver: Dave')
      await page.getByRole('button', { name: 'Print Receipt', exact: true }).click()
      await expect.poll(() => count(page, 'Thank you for your order!')).toBe(2)
      await page.getByRole('button', { name: 'Close receipt' }).click()

      await page.getByRole('tab', { name: 'Refunds' }).click()
      await page.getByRole('button', { name: 'Print refund receipt for #AAA111' }).click()
      await expect.poll(() => count(page, 'REFUND RECEIPT')).toBe(1)
      await page.getByRole('button', { name: 'Print Refund Receipt', exact: true }).click()
      await expect.poll(() => count(page, 'REFUND RECEIPT')).toBe(2)
      expect(await count(page, '#AAA111')).toBe(4)
      expect((await printer(page)).browserPrints).toBe(0)
      expect(await overflow(page)).toBeLessThanOrEqual(1)
    })

    test('a receipt that fails offers the browser only while that receipt is open', async ({ page }) => {
      await page.goto('/admin/receipts')
      await setUpPrinter(page)
      await setPaperOut(page, true)
      await page.getByRole('button', { name: 'Print receipt', exact: true }).first().click()
      const failure = page.getByRole('alert').filter({ hasText: 'did not print' })
      await expect(failure).toContainText('Receipt #AAA111 did not print. The printer is out of paper.')
      const useBrowser = failure.getByRole('button', { name: 'Use tablet printing' })
      await expect(useBrowser).toBeVisible()
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/fail-${page.viewportSize()!.width}.png` })
      expect(await overflow(page)).toBeLessThanOrEqual(1)

      await page.getByRole('button', { name: 'Close receipt' }).click()
      await expect(useBrowser).toHaveCount(0)
      await page.getByText('#BBB222').filter({ visible: true }).first().click()
      await expect(page.getByRole('heading', { name: 'Order #BBB222' })).toBeVisible()
      await expect(useBrowser).toHaveCount(0)

      await setPaperOut(page, false)
      await failure.getByRole('button', { name: 'Try again' }).click()
      await expect.poll(() => count(page, '#AAA111')).toBe(1)
      expect(await sent(page)).not.toContain('#BBB222')
      await expect(failure).toHaveCount(0)
    })

    test('orders and the 80mm report print on the Epson', async ({ page }) => {
      await page.goto('/admin/orders')
      await setUpPrinter(page)
      await page.getByText('#AAA111').first().click()
      await page.getByRole('button', { name: 'Print Receipt', exact: true }).click()
      await expect.poll(() => sent(page)).toContain('Thank you for your order!')

      await page.goto('/admin/reports')
      await page.getByRole('button', { name: 'Print 80mm' }).click()
      // The page was reloaded and the browser lists no printer: connect once, then it prints.
      await page.getByRole('alert').getByRole('button', { name: 'Connect printer' }).click()
      await expect.poll(() => sent(page)).toContain('DAY END REPORT (Z-REPORT)')
      expect((await printer(page)).browserPrints).toBe(0)
      expect(await overflow(page)).toBeLessThanOrEqual(1)
      await page.getByRole('button', { name: 'Print A4 / Save PDF' }).click()
      await expect.poll(async () => (await printer(page)).browserPrints).toBe(1)
    })

    test('with no Epson set up, the admin keeps the browser print window', async ({ page }) => {
      await page.goto('/admin/receipts')
      await page.getByRole('button', { name: 'Print receipt', exact: true }).first().click()
      await expect.poll(async () => (await printer(page)).browserPrints).toBe(1)
      for (const path of ['orders', 'reports', 'receipts', 'refunds']) {
        await page.goto(`/admin/${path}`)
        await expect(page.getByRole('button', { name: 'Set Up Printer' })).toBeVisible()
        await page.waitForLoadState('networkidle')
        if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${path}-${page.viewportSize()!.width}.png` })
        expect(await overflow(page)).toBeLessThanOrEqual(1)
      }
    })
  })
})
