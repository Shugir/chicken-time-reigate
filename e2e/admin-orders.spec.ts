import { test, expect, type Page } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'
import { randomUUID } from 'node:crypto'

/**
 * Order Management > Orders: who may move an order along or assign a driver, through the real
 * screen, API and local database. It makes its own staff, drivers and orders, and removes them.
 *
 * Needs NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY for the local stack in the
 * environment (`npx supabase status -o env` has both); skips without them.
 */
const LOCAL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? ''
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY ?? ''
// It writes to the database, so only ever this machine's.
test.skip(!/^http:\/\/(127\.0\.0\.1|localhost):/.test(LOCAL) || !SERVICE, 'needs the local Supabase stack')
const db = createClient(LOCAL || 'http://127.0.0.1:1', SERVICE || 'none', { auth: { persistSession: false } })

const RUN = `e2e-orders-${Date.now()}`
const PASSWORD = randomUUID()
const STAFF = {
  manage: ['OrdersDispatch', 'Kitchen', 'Fleet'],
  view: ['Orders'],
}
type Who = keyof typeof STAFF
const emailOf = (who: Who) => `${RUN}-${who}@chickentime.local`
const userIds: string[] = []
let drivers: { id: string; name: string }[] = []

async function must<T>(query: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<NonNullable<T>> {
  const { data, error } = await query
  if (error) throw new Error(error.message)
  return data as NonNullable<T>
}

async function makeOrder(status: string, order_type = 'delivery'): Promise<string> {
  const row = await must(db.from('orders').insert({
    status, order_type, customer_name: RUN, customer_phone: '07700 900321', total_amount: 12.5,
    ...(order_type === 'delivery' && { delivery_address: '1 Test Street', delivery_postcode: 'RH2 9AE' }),
  }).select('id').single())
  return row.id
}
const orderRow = (id: string) => must(db.from('orders').select('status, delivery_status, driver_id').eq('id', id).single())
const driverStatus = async (id: string) => (await must(db.from('drivers').select('status').eq('id', id).single())).status

test.beforeAll(async () => {
  for (const who of Object.keys(STAFF) as Who[]) {
    const { data, error } = await db.auth.admin.createUser({ email: emailOf(who), password: PASSWORD, email_confirm: true })
    if (error) throw error
    userIds.push(data.user.id)
    await must(db.from('staff_permissions').insert({ email: emailOf(who), role: 'staff', permissions: STAFF[who], user_id: data.user.id }).select('id'))
  }
  drivers = await must(db.from('drivers').insert(['A', 'B'].map((n) => ({ name: `${RUN}-${n}`, is_active: true, status: 'available' }))).select('id, name').order('name'))
})

test.afterAll(async () => {
  await must(db.from('orders').delete().eq('customer_name', RUN).select('id'))
  await must(db.from('drivers').delete().like('name', `${RUN}-%`).select('id'))
  await must(db.from('staff_permissions').delete().like('email', `${RUN}-%`).select('id'))
  for (const id of userIds) await db.auth.admin.deleteUser(id)
})

async function openOrders(page: Page, who: Who) {
  await page.goto('/sign-in')
  await page.waitForLoadState('load')
  await page.getByLabel(/email/i).first().fill(emailOf(who))
  await page.getByLabel(/password/i).first().fill(PASSWORD)
  await page.getByRole('button', { name: /sign in|log in/i }).first().click()
  await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'), { timeout: 30_000 })
  await page.goto('/admin/orders')
  await expect(page.getByRole('heading', { name: 'Orders', exact: true })).toBeVisible()
  await page.getByRole('searchbox', { name: 'Search orders' }).fill(RUN)
}
const card = (page: Page, id: string) => page.locator(`[data-order="${id}"]`)
const noOverflow = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1)

test('staff without the permission can look but not touch, and the API refuses them', async ({ page }) => {
  const id = await makeOrder('preparing')
  await openOrders(page, 'view')
  await expect(card(page, id)).toContainText('Preparing')
  await expect(page.getByText('View only')).toBeVisible()
  await expect(page.getByRole('group', { name: /manage order/i })).toHaveCount(0)

  await card(page, id).getByRole('button').click()
  await expect(page.getByRole('button', { name: 'Close receipt' })).toBeVisible()
  await expect(page.getByRole('group', { name: /manage order/i })).toHaveCount(0)

  for (const data of [{ action: 'ready' }, { action: 'cancel' }, { action: 'assign', driver_id: drivers[0].id }]) {
    expect((await page.request.patch(`/api/admin/orders/${id}`, { data })).status(), data.action).toBe(403)
  }
  expect(await orderRow(id)).toEqual({ status: 'preparing', delivery_status: null, driver_id: null })
  await noOverflow(page)
})

test('a delivery goes from preparing to delivered in the list, changing driver on the way', async ({ page }) => {
  const id = await makeOrder('preparing')
  await openOrders(page, 'manage')
  const row = card(page, id)
  await row.getByRole('button', { name: 'Mark ready' }).click()

  await row.getByLabel(/^Driver for order/).selectOption(drivers[0].id)
  await row.getByRole('button', { name: 'Send out' }).click()
  await expect(row).toContainText(`Driver: ${drivers[0].name}`)
  await expect(row).toContainText('Out for delivery')
  expect(await orderRow(id)).toEqual({ status: 'dispatched', delivery_status: 'out_for_delivery', driver_id: drivers[0].id })
  expect(await driverStatus(drivers[0].id)).toBe('on_delivery')
  await noOverflow(page)

  await row.getByLabel(/^Change driver for order/).selectOption(drivers[1].id)
  await row.getByRole('button', { name: 'Reassign' }).click()
  await expect(row).toContainText(`Driver: ${drivers[1].name}`)
  expect([await driverStatus(drivers[0].id), await driverStatus(drivers[1].id)]).toEqual(['available', 'on_delivery'])

  await row.getByRole('button', { name: 'Mark delivered' }).click()
  // Finished orders leave the Active tab.
  await expect(row).toHaveCount(0)
  expect(await orderRow(id)).toEqual({ status: 'delivered', delivery_status: 'delivered', driver_id: drivers[1].id })
  expect(await driverStatus(drivers[1].id)).toBe('available')
})

test('the order panel cancels after confirming, and a stale step is refused', async ({ page }) => {
  const [id, pickup] = [await makeOrder('preparing'), await makeOrder('ready', 'pickup')]
  await openOrders(page, 'manage')
  await card(page, id).getByRole('button', { name: new RegExp(`#${id.slice(-6)}`, 'i') }).first().click()
  const panel = page.getByRole('group', { name: /manage order/i }).last()
  await panel.getByRole('button', { name: 'Cancel order' }).click()

  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('does not refund them')
  await noOverflow(page)
  // Escape keeps the order and leaves the panel open.
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Close receipt' })).toBeVisible()
  expect((await orderRow(id)).status).toBe('preparing')

  await panel.getByRole('button', { name: 'Cancel order' }).click()
  await dialog.getByRole('button', { name: 'Cancel order' }).click()
  await expect(card(page, id)).toHaveCount(0)
  expect((await orderRow(id)).status).toBe('cancelled')

  // The kitchen moved it on after this list was loaded.
  await must(db.from('orders').update({ status: 'delivered' }).eq('id', pickup).select('id'))
  expect((await page.request.patch(`/api/admin/orders/${pickup}`, { data: { action: 'complete' } })).status()).toBe(409)
})

test('Kitchen Display and Live Dispatch open their own board in /ops', async ({ page }) => {
  await openOrders(page, 'manage')
  const nav = page.locator('#admin-nav')
  for (const [name, view, tab] of [['Kitchen Display', 'kitchen', 'Kitchen'], ['Live Dispatch', 'dispatch', 'Dispatch']]) {
    await expect(nav.locator('a', { hasText: name })).toHaveAttribute('href', `/ops?view=${view}`)
    const board = await page.context().newPage()
    await board.goto(`/ops?view=${view}`)
    await expect(board.getByRole('navigation', { name: 'Switch board' }).getByRole('button', { name: tab })).toHaveAttribute('aria-current', 'page')
    await board.close()
  }
})
