import { test, expect, type Page } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'
import { randomUUID } from 'node:crypto'

/**
 * The four installed apps keep to themselves: each one signs in to, and out of, its own area.
 * Makes two staff accounts in the local database and removes them. Needs
 * NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY for the local stack; skips without them.
 */
const LOCAL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? ''
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY ?? ''
test.skip(!/^http:\/\/(127\.0\.0\.1|localhost):/.test(LOCAL) || !SERVICE, 'needs the local Supabase stack')
const db = createClient(LOCAL || 'http://127.0.0.1:1', SERVICE || 'none', { auth: { persistSession: false } })

const RUN = `e2e-apps-${randomUUID().slice(0, 8)}`
const PASSWORD = randomUUID()
const STAFF = { manager: ['Dashboard', 'Orders', 'Kitchen', 'Fleet'], kitchen: ['Kitchen'] }
type Who = keyof typeof STAFF
const emailOf = (who: Who) => `${RUN}-${who}@chickentime.local`
const userIds: string[] = []

test.beforeAll(async () => {
  for (const who of Object.keys(STAFF) as Who[]) {
    const { data, error } = await db.auth.admin.createUser({ email: emailOf(who), password: PASSWORD, email_confirm: true })
    if (error) throw error
    userIds.push(data.user.id)
    const { error: e } = await db.from('staff_permissions').insert({ email: emailOf(who), role: 'staff', permissions: STAFF[who], user_id: data.user.id })
    if (e) throw e
  }
})
test.afterAll(async () => {
  await db.from('staff_permissions').delete().like('email', `${RUN}-%`)
  for (const id of userIds) await db.auth.admin.deleteUser(id)
})

const path = (page: Page) => new URL(page.url()).pathname
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
async function shot(page: Page, name: string) {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${page.viewportSize()!.width}.png` })
}

/**
 * The page as an installed app sees it. Chromium cannot emulate display-mode, so this makes
 * matchMedia say so and turns on the page's own display-mode style rules.
 */
async function installed(page: Page) {
  const rules = await page.evaluate(() => {
    const real = window.matchMedia.bind(window)
    window.matchMedia = (q) => real(q === '(display-mode: standalone)' ? 'all' : q)
    let found = 0
    const visit = (list: CSSRuleList) => {
      for (const rule of list) {
        if (rule instanceof CSSMediaRule && rule.media.mediaText === '(display-mode: standalone)') { rule.media.mediaText = 'all'; found++ }
        if ('cssRules' in rule) visit(rule.cssRules as CSSRuleList)
      }
    }
    for (const sheet of document.styleSheets) visit(sheet.cssRules)
    return found
  })
  expect(rules).toBeGreaterThan(0)
}

async function signIn(page: Page, who: Who) {
  await page.waitForLoadState('load')
  await page.getByLabel(/email/i).first().fill(emailOf(who))
  await page.getByLabel(/password/i).first().fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign In', exact: true }).click()
  await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'), { timeout: 30_000 })
}

test('CT Kitchen signs in to the kitchen, and signs out to its own sign-in', async ({ page }) => {
  await page.goto('/ops?source=pwa')
  await expect(page.getByRole('heading', { name: 'CT Kitchen' })).toBeVisible()
  await expect(page.locator('body > header, body > footer').filter({ visible: true })).toHaveCount(0)
  await expect(page.getByRole('link', { name: /home|back to site|sign up/i }).filter({ visible: true })).toHaveCount(0)
  expect(await overflow(page)).toBeLessThanOrEqual(0)
  await shot(page, 'kitchen-sign-in')

  await signIn(page, 'manager')
  await expect(page.getByRole('navigation', { name: 'Switch board' })).toBeVisible()
  expect(path(page)).toBe('/ops')
  await expect(page.locator('a[href^="/admin"], a[href="/kitchen"]')).toHaveCount(0)

  const more = page.getByRole('button', { name: 'More actions' })
  if (await more.isVisible()) await more.click()
  await page.getByText('Sign Out', { exact: true }).filter({ visible: true }).click()
  await expect(page.getByRole('heading', { name: 'CT Kitchen' })).toBeVisible()
})

test('CT Driver signs in to the driver board only', async ({ page }) => {
  await page.goto('/driver?source=pwa')
  await expect(page.getByRole('heading', { name: 'CT Driver' })).toBeVisible()
  await signIn(page, 'manager')
  await expect(page).toHaveURL(/\/driver\/dashboard/)
  await expect(page.getByText('Not a Driver')).toBeVisible()
  await page.getByRole('button', { name: 'Sign Out' }).click()
  await expect(page.getByRole('heading', { name: 'CT Driver' })).toBeVisible()
})

test('CT Admin signs in to the admin, without kitchen links once installed', async ({ page }) => {
  await page.goto('/admin?source=pwa')
  await expect(page.getByRole('heading', { name: 'CT Admin' })).toBeVisible()
  await signIn(page, 'manager')
  await expect(page).toHaveURL(/\/admin\/dashboard/)
  const kitchen = page.locator('a[href^="/ops"]').filter({ visible: true })
  await expect(kitchen.first()).toBeVisible()
  await installed(page)
  await expect(kitchen).toHaveCount(0)
  await expect(page.locator('a[href="/kitchen"], a[href="/admin/dispatch"]').filter({ visible: true })).toHaveCount(0)
  await shot(page, 'admin-installed')
  await page.getByRole('button', { name: 'Sign out' }).filter({ visible: true }).first().click()
  await expect(page.getByRole('heading', { name: 'CT Admin' })).toBeVisible()
})

test('the customer app stays on the public site, even for staff', async ({ page }) => {
  await page.goto('/sign-in')
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
  await expect(page.locator('body > header')).toBeVisible()
  await installed(page)
  await signIn(page, 'manager')
  await expect(page).toHaveURL(/\/account$/)
  const staff = page.locator('nav[aria-label="Staff areas"]')
  await expect(page.getByRole('region', { name: 'Account overview' })).toBeVisible()
  await expect(staff).toHaveCount(1)
  await expect(staff).toBeHidden()
})

test('My Account in a browser has a button for each area the person may open, and no other', async ({ page }) => {
  await page.goto('/ops')
  await signIn(page, 'manager')
  await page.goto('/account')
  const buttons = page.getByRole('navigation', { name: 'Staff areas' }).getByRole('link')
  await expect(buttons).toHaveText(['Admin', 'Kitchen & Dispatch'])
  await expect(page.getByRole('region', { name: 'Account overview' })).toBeVisible()
  expect(await overflow(page)).toBeLessThanOrEqual(0)
  await shot(page, 'account')
  await buttons.nth(1).click()
  await expect(page).toHaveURL(/\/ops/)
  await page.goto('/account')
  await buttons.first().click()
  await expect(page).toHaveURL(/\/admin\/dashboard/)

  await page.context().clearCookies()
  await page.goto('/ops')
  await signIn(page, 'kitchen')
  await page.goto('/account')
  await expect(buttons).toHaveText(['Kitchen'])
})

test('an app the person may not use offers another sign-in, not another app', async ({ page }) => {
  await page.goto('/ops')
  await signIn(page, 'kitchen')
  await expect(page.getByText('Kitchen Display')).toBeVisible()
  await page.goto('/admin?source=pwa')
  await expect(page.getByRole('heading', { name: 'Access Denied' })).toBeVisible()
  expect(await overflow(page)).toBeLessThanOrEqual(0)
  await shot(page, 'denied')
  await page.getByRole('link', { name: 'Sign in as someone else' }).click()
  await expect(page.getByRole('heading', { name: 'CT Admin' })).toBeVisible()
})
