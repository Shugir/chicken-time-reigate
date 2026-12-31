import { test, expect, type Page } from '@playwright/test'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { randomUUID } from 'node:crypto'
import sharp from 'sharp'

/**
 * Who may write menu photos and the logo, against the local storage server, nothing stubbed.
 * It replaces the local logo while it runs and puts it back.
 *
 * Needs NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY for
 * the local stack in the environment (`npx supabase status -o env` has them); skips without them.
 */
const LOCAL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? ''
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? ''
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY ?? ''
// It writes to the database, so only ever this machine's.
test.skip(!/^http:\/\/(127\.0\.0\.1|localhost):/.test(LOCAL) || !ANON || !SERVICE, 'needs the local Supabase stack')
const client = (key: string) => createClient(LOCAL || 'http://127.0.0.1:1', key || 'none', { auth: { persistSession: false } })
const db = client(SERVICE)

const RUN = `e2e-storage-${Date.now()}`
const PASSWORD = randomUUID()
const LOGO = 'logos/logo'
const emailOf = (who: string) => `${RUN}-${who}@chickentime.local`
const STAFF: Record<string, string[]> = { menu: ['MenuManager'], settings: ['StoreSettings'] }
const BUCKETS = ['menu-images', 'brand']
const userIds: string[] = []
const menuUploads: string[] = []
let oldLogo: Blob | null | undefined
let oldLogoUrl: string | null | undefined

const picture = (background: string) => sharp({ create: { width: 64, height: 64, channels: 3, background } }).png().toBuffer()
const publicUrl = (bucket: string, path: string) => db.storage.from(bucket).getPublicUrl(path).data.publicUrl
async function stored(bucket: string, path: string): Promise<Buffer> {
  const { data, error } = await db.storage.from(bucket).download(path)
  if (error) throw error
  return Buffer.from(await data.arrayBuffer())
}
async function as(who: string): Promise<SupabaseClient> {
  const c = client(ANON)
  const { error } = await c.auth.signInWithPassword({ email: emailOf(who), password: PASSWORD })
  if (error) throw error
  return c
}
async function signIn(page: Page, who: string) {
  await page.goto('/sign-in')
  await page.waitForLoadState('load')
  await page.getByLabel(/email/i).first().fill(emailOf(who))
  await page.getByLabel(/password/i).first().fill(PASSWORD)
  await page.getByRole('button', { name: /sign in|log in/i }).first().click()
  await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'), { timeout: 30_000 })
}

test.beforeAll(async () => {
  // Stop here rather than replace a logo that cannot be read, and so could not be put back.
  const logo = await db.storage.from('brand').download(LOGO)
  if (logo.error && !/not found/i.test(logo.error.message)) throw logo.error
  oldLogo = logo.data
  const settings = await db.from('store_settings').select('logo_url').eq('id', 1).single()
  if (settings.error) throw settings.error
  oldLogoUrl = settings.data.logo_url
  for (const who of ['customer', ...Object.keys(STAFF)]) {
    const { data, error } = await db.auth.admin.createUser({ email: emailOf(who), password: PASSWORD, email_confirm: true })
    if (error) throw error
    userIds.push(data.user.id)
    if (!STAFF[who]) continue
    const row = await db.from('staff_permissions').insert({ email: emailOf(who), role: 'staff', permissions: STAFF[who], user_id: data.user.id })
    if (row.error) throw row.error
  }
  for (const bucket of BUCKETS) {
    const { error } = await db.storage.from(bucket).upload(`${RUN}/kept.png`, await picture('#00aa00'), { contentType: 'image/png' })
    if (error) throw error
  }
})
test.afterAll(async () => {
  if (oldLogo) {
    const { error } = await db.storage.from('brand').upload(LOGO, oldLogo, { upsert: true, contentType: oldLogo.type })
    if (error) throw error
  } else if (oldLogo === null) await db.storage.from('brand').remove([LOGO])
  if (oldLogoUrl !== undefined) await db.from('store_settings').update({ logo_url: oldLogoUrl }).eq('id', 1)
  for (const bucket of BUCKETS) await db.storage.from(bucket).remove([`${RUN}/kept.png`, `${RUN}/new.png`])
  if (menuUploads.length) await db.storage.from('menu-images').remove(menuUploads)
  await db.from('staff_permissions').delete().like('email', `${RUN}-%`)
  for (const id of userIds) await db.auth.admin.deleteUser(id)
})

test('a customer cannot add, replace or delete menu photos or brand images, but can see them', async ({ page }) => {
  const customer = await as('customer')
  const red = await picture('#ff0000')
  const REFUSED = /row-level security/
  for (const bucket of BUCKETS) {
    const files = customer.storage.from(bucket)
    const kept = `${RUN}/kept.png`
    const before = await stored(bucket, kept)

    expect((await files.upload(`${RUN}/new.png`, red, { contentType: 'image/png' })).error?.message, `${bucket} insert`).toMatch(REFUSED)
    expect((await files.upload(kept, red, { contentType: 'image/png', upsert: true })).error?.message, `${bucket} upsert`).toMatch(REFUSED)
    expect((await files.update(kept, red, { contentType: 'image/png' })).error, `${bucket} update`).not.toBeNull()
    // Storage answers a refused delete with "nothing deleted", not an error.
    expect((await files.remove([kept])).data ?? [], `${bucket} delete`).toEqual([])

    expect((await stored(bucket, kept)).equals(before), `${bucket} unchanged`).toBe(true)
    expect((await page.request.get(publicUrl(bucket, kept))).ok(), `${bucket} public`).toBe(true)
  }
  expect((await customer.storage.from('brand').upload(LOGO, red, { contentType: 'image/png', upsert: true })).error?.message).toMatch(REFUSED)
})

test('staff write only what their permission covers', async () => {
  const red = await picture('#ff0000')
  const REFUSED = /row-level security/
  const menu = await as('menu')
  expect((await menu.storage.from('brand').upload(LOGO, red, { contentType: 'image/png', upsert: true })).error?.message).toMatch(REFUSED)
  // The logo permission covers the logo file and nothing else in the bucket.
  const settings = await as('settings')
  expect((await settings.storage.from('brand').upload(`${RUN}/new.png`, red, { contentType: 'image/png' })).error?.message).toMatch(REFUSED)
})

test('staff with Menu Manager upload a menu photo', async ({ page }) => {
  await signIn(page, 'menu')
  const photo = await picture('#0000ff')
  const res = await page.request.post('/api/admin/menu/upload', {
    multipart: { folder: 'menu-items', file: { name: 'photo.png', mimeType: 'image/png', buffer: photo } },
  })
  expect(res.status()).toBe(201)
  const { url } = await res.json()
  menuUploads.push(url.split('/menu-images/')[1])
  const seen = await page.request.get(url)
  expect((await seen.body()).equals(photo)).toBe(true)
})

test('staff with Store Settings upload a new logo from the settings page', async ({ page }) => {
  await signIn(page, 'settings')
  await page.goto('/admin/settings')
  // Twice, so the file is replaced even when there was no logo to start with.
  for (const colour of ['#0000ff', '#ffff00']) {
    const logo = await picture(colour)
    const saved = page.waitForResponse((r) => r.url().includes('/api/admin/store-settings') && r.request().method() === 'PATCH')
    await page.getByLabel('Upload new logo').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: logo })
    expect((await saved).ok()).toBe(true)
    await expect(page.getByLabel('Upload new logo')).toBeEnabled()
    expect((await stored('brand', LOGO)).equals(logo)).toBe(true)
  }
})
