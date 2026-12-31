import { test, expect, type Page } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'
import { randomUUID } from 'node:crypto'
import sharp from 'sharp'

/**
 * Design Page > HomePage, through the real screen, API, storage and local database, to the
 * public homepage. It puts the homepage settings back as they were.
 *
 * Needs NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY for the local stack in the
 * environment (`npx supabase status -o env` has both); skips without them.
 */
const LOCAL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? ''
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY ?? ''
// It writes to the database, so only ever this machine's.
test.skip(!/^http:\/\/(127\.0\.0\.1|localhost):/.test(LOCAL) || !SERVICE, 'needs the local Supabase stack')
const db = createClient(LOCAL || 'http://127.0.0.1:1', SERVICE || 'none', { auth: { persistSession: false } })

const RUN = `e2e-home-${Date.now()}`
const PASSWORD = randomUUID()
const emailOf = (role: string) => `${RUN}-${role}@chickentime.local`
const userIds: string[] = []
const CHOICE = 'hero_image, products_mode, products, category_ids, deals_mode, deal_ids, deal_category_ids'
let before: Record<string, unknown>
let items: { id: string; name: string }[]
let deals: { id: string; name: string }[]

async function must<T>(query: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<NonNullable<T>> {
  const { data, error } = await query
  if (error) throw new Error(error.message)
  return data as NonNullable<T>
}
const picture = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: '#1f7a3d' } }).jpeg().toBuffer()

test.beforeAll(async () => {
  before = await must(db.from('homepage_settings').select(CHOICE).eq('id', 1).single())
  for (const role of ['manager', 'staff']) {
    const { data, error } = await db.auth.admin.createUser({ email: emailOf(role), password: PASSWORD, email_confirm: true })
    if (error) throw error
    userIds.push(data.user.id)
    // The manager gets it from the role alone.
    await must(db.from('staff_permissions').insert({ email: emailOf(role), role, permissions: role === 'staff' ? ['Orders'] : [], user_id: data.user.id }).select('id'))
  }
  await must(db.from('categories').insert({ name: RUN, slug: RUN, sort_order: 999 }).select('id'))
  items = await must(db.from('menu_items').insert([
    { name: `${RUN} A`, price: 4.5, category: RUN, is_available: true, description: 'First test product' },
    { name: `${RUN} B`, price: 7.25, category: RUN, is_available: true, description: null },
    { name: `${RUN} C`, price: 9, category: RUN, is_available: false, description: null },
  ]).select('id, name').order('name'))
  const place = { name: RUN, slug: RUN, image_url: '/hero-menu.webp', sort_order: 999 }
  const [section] = await must(db.from('deal_sections').insert(place).select('id'))
  const [category] = await must(db.from('deal_categories').insert({ ...place, section_id: section.id }).select('id'))
  const deal = (name: string, item: number, over: object = {}) => ({
    type: 'bundle', name: `${RUN} deal ${name}`, section_id: section.id, category_id: category.id, image_url: '/hero-menu.webp', price: 12.34,
    config: { price: 12.34, groups: [{ label: 'Test main', min_qty: 2, max_qty: 2, item_ids: [items[item].id] }] }, ...over,
  })
  deals = await must(db.from('deals').insert([
    deal('A', 0),
    deal('B', 1, { image_url: '', custom_label: 'NEW' }),
    deal('C', 0, { available_until: '2026-01-01T00:00:00Z' }),
    deal('D', 2),
  ]).select('id, name').order('name'))
})
test.beforeEach(async () => {
  await must(db.from('homepage_settings').update({ hero_image: null, products_mode: 'auto', products: [], category_ids: [], deals_mode: 'off', deal_ids: [], deal_category_ids: [] }).eq('id', 1).select('id'))
})
test.afterAll(async () => {
  if (before) await must(db.from('homepage_settings').update(before).eq('id', 1).select('id'))
  await must(db.from('deals').delete().like('name', `${RUN}%`).select('id'))
  await must(db.from('deal_categories').delete().eq('slug', RUN).select('id'))
  await must(db.from('deal_sections').delete().eq('slug', RUN).select('id'))
  await must(db.from('menu_items').delete().like('name', `${RUN}%`).select('id'))
  await must(db.from('categories').delete().eq('slug', RUN).select('id'))
  await must(db.from('staff_permissions').delete().like('email', `${RUN}-%`).select('id'))
  for (const id of userIds) await db.auth.admin.deleteUser(id)
})

async function signIn(page: Page, role: string) {
  await page.goto('/sign-in')
  await page.waitForLoadState('load')
  await page.getByLabel(/email/i).first().fill(emailOf(role))
  await page.getByLabel(/password/i).first().fill(PASSWORD)
  await page.getByRole('button', { name: /sign in|log in/i }).first().click()
  await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'), { timeout: 30_000 })
}
const noOverflow = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1)
const heroSrc = (page: Page) => page.locator('section img').first().evaluate((i: HTMLImageElement) => decodeURIComponent(i.currentSrc || i.src))
/**
 * Opens the homepage as the server has it now. `next start` lets the browser keep showing its own old
 * copy (stale-while-revalidate); Vercel sends browsers `max-age=0, must-revalidate`, which reload matches.
 */
const visitShop = async (shop: Page) => {
  await shop.goto('/')
  await shop.reload()
}
const upload = (page: Page, buffer: Buffer) =>
  page.getByLabel('New homepage picture').setInputFiles({ name: 'hero.jpg', mimeType: 'image/jpeg', buffer })

test('a manager previews and publishes a picture, then goes back to the default', async ({ page }) => {
  await signIn(page, 'manager')
  await page.goto('/admin/design/homepage')
  await expect(page.locator('#admin-nav')).toContainText('11Design Page')
  await expect(page.getByText('Default picture is live')).toBeVisible()
  await noOverflow(page)

  await upload(page, await picture(1200, 800))
  await expect(page.locator('#hero').getByRole('alert')).toContainText('must be at least 1920 x 1016 pixels; yours is 1200 x 800 pixels')
  await expect(page.getByRole('button', { name: 'Publish', exact: true })).toHaveCount(0)

  await upload(page, await picture(2400, 1500))
  await expect(page.getByText('Preview, not live yet')).toBeVisible()
  for (const view of ['Mobile', 'Tablet', 'Desktop']) {
    const frame = page.frameLocator(`iframe[title="${view} preview"]`)
    await expect(frame.getByRole('heading', { name: /crispy chicken/i })).toBeAttached()
    await expect(frame.locator('section img').first()).toHaveAttribute('src', /-2400x1500\.webp/)
  }
  await noOverflow(page)

  // Customers still have the old one until it is published.
  const shop = await page.context().newPage()
  await visitShop(shop)
  expect(await heroSrc(shop)).toContain('/hero-menu.webp')

  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  await expect(page.getByText('Your picture is live')).toBeVisible()
  await visitShop(shop)
  await expect.poll(() => heroSrc(shop)).toContain('-2400x1500.webp')
  expect(await shop.locator('section img').first().evaluate((i: HTMLImageElement) => i.decode().then(() => i.naturalWidth))).toBeGreaterThan(0)
  await noOverflow(shop)

  // The picture's file cannot be reached: the default takes its place.
  const broken = await page.context().newPage()
  await broken.route(/site-images/, (r) => r.abort())
  await broken.goto('/')
  await expect.poll(() => heroSrc(broken)).toContain('/hero-menu.webp')

  await page.getByRole('button', { name: 'Go back to the default picture' }).click()
  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  await expect(page.getByText('Default picture is live')).toBeVisible()
  await visitShop(shop)
  expect(await heroSrc(shop)).toContain('/hero-menu.webp')
})

test('chosen products, their order and badge, then a category, reach the homepage', async ({ page }) => {
  await signIn(page, 'manager')
  await page.goto('/admin/design/homepage')
  await page.getByRole('radio', { name: 'Products I choose' }).check()
  await page.getByRole('button', { name: 'Publish products' }).click()
  await expect(page.getByText('Choose at least one product.')).toBeVisible()

  await page.getByPlaceholder('Search products').fill(RUN)
  for (const i of items) await page.getByRole('checkbox', { name: new RegExp(i.name) }).check()
  await page.getByLabel(`Badge for ${items[1].name}`).selectOption('HOT')
  await page.getByRole('button', { name: `Move ${items[1].name} up` }).click()
  await expect(page.getByText('Sold out: customers do not see it here')).toBeVisible()
  await expect(page.getByText('Customers will see 2 products')).toBeVisible()
  await noOverflow(page)
  await page.getByRole('button', { name: 'Publish products' }).click()
  await expect(page.getByText('The homepage products are live')).toBeVisible()

  const shop = await page.context().newPage()
  await visitShop(shop)
  const cards = shop.locator('a[href^="/order/customize/"]')
  await expect(cards).toHaveCount(2)
  await expect(cards.nth(0)).toContainText(`${items[1].name}`)
  await expect(cards.nth(0)).toContainText('HOT')
  await expect(cards.nth(0)).toContainText('£7.25')
  await expect(cards.nth(1)).toContainText('First test product')
  await expect(shop.getByText('Spicy Double Stack')).toHaveCount(0)
  await noOverflow(shop)

  await cards.nth(1).click()
  await expect(shop).toHaveURL(new RegExp(`/order/customize/${items[0].id}`))
  await expect(shop.getByRole('heading', { name: items[0].name }).first()).toBeVisible()

  await page.getByRole('radio', { name: 'Whole categories' }).check()
  await page.getByRole('button', { name: new RegExp(`${RUN} \\(2\\)`) }).click()
  // The button is also disabled while saving, so wait for the save itself.
  const saved = page.waitForResponse((r) => r.request().method() === 'PATCH' && r.url().endsWith('/api/admin/homepage'))
  await page.getByRole('button', { name: 'Publish products' }).click()
  expect((await saved).status()).toBe(200)
  await visitShop(shop)
  await expect(cards).toHaveCount(2)
  await expect(cards.nth(0)).toContainText(items[0].name)
})

test('chosen deals reach the homepage above the products, and leave it when they end or are switched off', async ({ page }) => {
  const publishDeals = async () => {
    const saved = page.waitForResponse((r) => r.request().method() === 'PATCH' && r.url().endsWith('/api/admin/homepage'))
    await page.getByRole('button', { name: 'Publish deals' }).click()
    expect((await saved).status()).toBe(200)
  }
  await signIn(page, 'manager')
  await page.goto('/admin/design/homepage')
  const editor = page.locator('#deals')
  await expect(editor.getByText('The deals section is switched off.')).toBeVisible()
  await editor.getByRole('radio', { name: 'Deals I choose' }).check()
  await editor.getByPlaceholder('Search deals').fill(RUN)
  for (const d of deals) await editor.getByRole('checkbox', { name: new RegExp(d.name) }).check()
  await editor.getByRole('button', { name: `Move ${deals[1].name} up` }).click()
  await expect(editor.getByText('Ended: customers do not see it here')).toBeVisible()
  await expect(editor.getByText('Its items are sold out: customers do not see it here')).toBeVisible()
  await expect(editor.getByText('Customers will see 2 deals')).toBeVisible()
  await noOverflow(page)
  await publishDeals()

  const shop = await page.context().newPage()
  await visitShop(shop)
  const row = shop.getByRole('region', { name: /deal today/i })
  const cards = row.locator('a[href^="/order/deal/"]')
  await expect(cards).toHaveCount(2)
  await expect(cards.nth(0)).toContainText(deals[1].name)
  await expect(cards.nth(0)).toContainText('NEW')
  await expect(cards.nth(1)).toContainText('2 x Test main')
  await expect(cards.nth(1)).toContainText('£12.34')
  // Directly before the products.
  expect(await row.evaluate((el) => el.nextElementSibling?.getAttribute('aria-labelledby'))).toBe('home-products')
  await noOverflow(shop)

  // The deal's own page has the same price.
  await cards.nth(1).click()
  await expect(shop).toHaveURL(new RegExp(`/order/deal/${deals[0].id}`))
  await expect(shop.getByRole('heading', { name: deals[0].name }).first()).toBeVisible()
  await expect(shop.getByText('£12.34 deal')).toBeVisible()

  // A deal that ends while its page is cached is taken off without anyone saving anything.
  const ends = Date.now() + 8_000
  await must(db.from('deals').update({ available_until: new Date(ends).toISOString() }).eq('id', deals[0].id).select('id'))
  await editor.getByRole('radio', { name: 'Whole deal categories' }).check()
  await editor.getByRole('button', { name: new RegExp(`${RUN} \\(2\\)`) }).click()
  await publishDeals()
  await visitShop(shop)
  await expect(cards).toHaveCount(2)
  await expect.poll(() => Date.now(), { timeout: 15_000 }).toBeGreaterThan(ends)
  await shop.reload()
  await expect(cards).toHaveCount(1)
  await expect(cards.first()).toContainText(deals[1].name)

  // Switched off: no gap is left.
  await editor.getByRole('radio', { name: 'No deals' }).check()
  await publishDeals()
  await visitShop(shop)
  await expect(shop.getByRole('region', { name: /stop ordering/i })).toBeVisible()
  await expect(row).toHaveCount(0)
})

test('staff without the permission get neither the page, the preview nor the API', async ({ page }) => {
  await signIn(page, 'staff')
  await page.goto('/admin/design/homepage')
  await expect(page.getByRole('heading', { name: 'Access Denied' })).toBeVisible()
  expect((await page.request.get('/api/admin/homepage')).status()).toBe(403)
  expect((await page.request.patch('/api/admin/homepage', { data: { hero_image: null } })).status()).toBe(403)
  expect((await page.request.post('/api/admin/homepage/hero', { multipart: { file: { name: 'a.jpg', mimeType: 'image/jpeg', buffer: await picture(2400, 1500) } } })).status()).toBe(403)
  await page.goto('/preview/home')
  await expect(page.getByRole('heading', { name: /crispy chicken/i })).toHaveCount(0)
})
