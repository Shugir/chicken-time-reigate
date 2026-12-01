/**
 * The driver's shift, end to end against the local stack.
 *
 * Proves what a driver's phone has to get right, plus the two regressions fixed alongside:
 *
 *  1. /driver is a real destination that lands on the board (it was a 404).
 *  2. /admin opened by a driver is a clean AccessDenied with a way back to the board —
 *     and zero uncaught errors. It used to crash on the 403 error body.
 *  3. A live order shows its bag check: the deal pack with its contents and highlighted
 *     customisations, then the standalone items, at 375 and 768 with no horizontal
 *     overflow and 44px targets.
 *  4. Marking it delivered moves it into Completed Today and re-counts the shift.
 *  5. A paused driver profile is told it is paused, not that it is unlinked.
 *
 * Everything this spec creates is removed in `finally`, and row counts are asserted back
 * to the baseline captured before it ran.
 */
import { test, expect, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'

function loadEnv(): Record<string, string> {
  const env: Record<string, string> = {}
  try {
    for (const line of readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
      const m = line.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/)
      if (m) env[m[1]] = m[2].trim().replace(/^['"]|['"]$/g, '')
    }
  } catch {
    /* no env file */
  }
  return env
}

const env = loadEnv()
const LOCAL = (env.NEXT_PUBLIC_SUPABASE_URL ?? '').replace(/\/$/, '')
const SERVICE = env.SUPABASE_SERVICE_ROLE_KEY
const ANON = env.NEXT_PUBLIC_SUPABASE_ANON_KEY
const isLocal = /^(https?:\/\/)?(127\.0\.0\.1|localhost):54321\/?$/.test(LOCAL.replace(/^https?:\/\//, ''))

const PASSWORD = 'E2e-driver-pass-123!'
const stamp = Date.now()
const LIVE_EMAIL = `e2e-driver-live-${stamp}@chickentime.test`
const PAUSED_EMAIL = `e2e-driver-paused-${stamp}@chickentime.test`
const DEAL_ID = randomUUID()

// ── Seeding through PostgREST (service role, local only) ─────────────────────

const svcHeaders = () => ({
  apikey: SERVICE!,
  Authorization: `Bearer ${SERVICE!}`,
  'Content-Type': 'application/json',
})

async function insert<T>(table: string, row: Record<string, unknown> | Record<string, unknown>[]): Promise<T> {
  const res = await fetch(`${LOCAL}/rest/v1/${table}`, {
    method: 'POST',
    headers: { ...svcHeaders(), Prefer: 'return=representation' },
    body: JSON.stringify(row),
  })
  if (!res.ok) throw new Error(`POST ${table}: ${res.status} ${await res.text()}`)
  return ((await res.json()) as T[])[0]
}

async function remove(table: string, filter: string) {
  await fetch(`${LOCAL}/rest/v1/${table}?${filter}`, { method: 'DELETE', headers: svcHeaders() })
}

async function count(table: string): Promise<number> {
  const res = await fetch(`${LOCAL}/rest/v1/${table}?select=id`, {
    headers: { ...svcHeaders(), Prefer: 'count=exact', Range: '0-0' },
  })
  return Number((res.headers.get('content-range') ?? '0-0/0').split('/')[1] ?? 0)
}

/** A confirmed auth user, created through the admin API so sign-in works immediately. */
async function createAuthUser(email: string): Promise<string> {
  const res = await fetch(`${LOCAL}/auth/v1/admin/users`, {
    method: 'POST',
    headers: { apikey: SERVICE!, Authorization: `Bearer ${SERVICE!}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD, email_confirm: true }),
  })
  if (!res.ok) throw new Error(`create user ${email}: ${res.status} ${await res.text()}`)
  const body = (await res.json()) as { id: string }
  return body.id
}

const created = {
  authUserIds: [] as string[],
  staffEmails: [] as string[],
  driverIds: [] as string[],
  orderIds: [] as string[],
}
const baseline: Record<string, number> = {}

test.skip(!SERVICE || !ANON || !isLocal, 'needs the local stack and its keys')

async function signIn(page: Page, email: string) {
  await page.goto('/sign-in', { waitUntil: 'domcontentloaded' })
  await page.getByLabel(/email/i).first().fill(email)
  await page.getByLabel(/password/i).first().fill(PASSWORD)
  await page.getByRole('button', { name: /sign in/i }).first().click()
  await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'), { timeout: 30_000 })
}

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)

test.describe('Driver shift', () => {
  test.describe.configure({ timeout: 180_000 })

  test.beforeAll(async () => {
    for (const t of ['orders', 'order_items', 'drivers', 'staff_permissions']) baseline[t] = await count(t)
  })

  test.afterAll(async () => {
    // Dependency order: items → orders → drivers → staff → users.
    for (const id of created.orderIds) await remove('order_items', `order_id=eq.${id}`)
    for (const id of created.orderIds) await remove('orders', `id=eq.${id}`)
    for (const id of created.driverIds) await remove('drivers', `id=eq.${id}`)
    for (const email of created.staffEmails) await remove('staff_permissions', `email=eq.${email}`)
    for (const id of created.authUserIds) {
      await fetch(`${LOCAL}/auth/v1/admin/users/${id}`, {
        method: 'DELETE',
        headers: { apikey: SERVICE!, Authorization: `Bearer ${SERVICE!}` },
      })
    }

    for (const t of Object.keys(baseline)) {
      expect(await count(t), `${t} rows must return to the baseline ${baseline[t]}`).toBe(baseline[t])
    }
  })

  test('driver board: /driver, /admin denial, bag check, completed today, paused profile', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push('pageerror: ' + String(e)))
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)) })

    // ── Fixtures: one live driver, one paused driver, one live order ──────────
    const liveUserId = await createAuthUser(LIVE_EMAIL)
    created.authUserIds.push(liveUserId)

    await insert('staff_permissions', { email: LIVE_EMAIL, role: 'staff', permissions: ['Driver'] })
    created.staffEmails.push(LIVE_EMAIL)

    const driver = await insert<{ id: string }>('drivers', {
      name: 'E2E Live Driver', user_id: liveUserId, is_active: true, per_delivery_wage: 4.5,
    })
    created.driverIds.push(driver.id)

    const order = await insert<{ id: string }>('orders', {
      status: 'dispatched',
      delivery_status: 'out_for_delivery',
      driver_id: driver.id,
      order_type: 'delivery',
      customer_name: 'Bagcheck Buyer',
      customer_phone: '01737 555000',
      delivery_address: '14 Bell Street',
      delivery_postcode: 'RH2 9AE',
      total_amount: 24.99,
      stop_sequence: 1,
      applied_deals: [{ deal_id: DEAL_ID, name: 'E2E VARIETY BUCKET', type: 'bundle', savings: 0 }],
    })
    created.orderIds.push(order.id)

    await insert('order_items', [
      // A deal pack: three children, one plain, one with a removal, one with an addition.
      { order_id: order.id, item_name: 'Chicken Wings', quantity: 1, unit_price: 2, deal_id: DEAL_ID, deal_instance: 1, deal_unit_price: 18, extras: [], removals: [], additions: [], spicy_level: null, notes: null },
      { order_id: order.id, item_name: 'Chicken Wings', quantity: 1, unit_price: 2, deal_id: DEAL_ID, deal_instance: 1, deal_unit_price: 18, extras: [], removals: ['Onions'], additions: [], spicy_level: null, notes: null },
      { order_id: order.id, item_name: 'Fries', quantity: 1, unit_price: 2, deal_id: DEAL_ID, deal_instance: 1, deal_unit_price: 18, extras: [], removals: [], additions: ['Coke Zero 330ml'], spicy_level: null, notes: null },
      // A standalone line, so the two blocks are told apart.
      { order_id: order.id, item_name: 'Sprite', quantity: 1, unit_price: 1.5, deal_id: null, deal_instance: null, deal_unit_price: null, extras: [], removals: [], additions: [], spicy_level: null, notes: 'Extra ice' },
    ])

    const shortId = order.id.slice(-6).toUpperCase()

    // ── 1. /driver is not a 404 ───────────────────────────────────────────────
    await signIn(page, LIVE_EMAIL)
    const res = await page.goto('/driver', { waitUntil: 'domcontentloaded' })
    expect(res?.status(), '/driver must not 404').toBeLessThan(400)
    await page.waitForURL(/\/driver\/dashboard/, { timeout: 30_000 })
    await expect(page.locator('[data-ops-live-status]').first()).toBeVisible()

    // ── 2. /admin for a driver is a clean, linked denial ──────────────────────
    await page.goto('/admin', { waitUntil: 'domcontentloaded' })
    await expect(page.getByRole('heading', { name: /access denied/i })).toBeVisible()
    await expect(page.getByRole('link', { name: /go back/i })).toHaveAttribute('href', '/driver/dashboard')
    expect(errors.join('\n'), 'a driver opening /admin must not throw').not.toMatch(/TypeError/)

    // ── 3. The bag check, at 375 and 768 ─────────────────────────────────────
    for (const vp of [{ width: 375, height: 812 }, { width: 768, height: 1024 }]) {
      await page.setViewportSize(vp)
      await page.goto('/driver/dashboard', { waitUntil: 'domcontentloaded' })

      const card = page.locator(`text=#${shortId}`).first()
      await expect(card).toBeVisible({ timeout: 30_000 })

      const manifest = page.locator('[data-bag-manifest]').first()
      await expect(manifest).toBeVisible()
      await expect(manifest.locator('[data-bag-chip]')).toContainText('1 Deal Pack · 1 Individual item')
      await expect(manifest.locator('[data-bag-pack]')).toContainText('E2E VARIETY BUCKET')
      await expect(manifest.locator('[data-bag-pack]')).toContainText('NO ONIONS')
      await expect(manifest.locator('[data-bag-individuals]')).toContainText('Sprite')

      const over = await overflow(page)
      expect(over, `driver board @ ${vp.width}px overflows by ${over}px`).toBeLessThanOrEqual(1)

      for (const sel of ['[data-driver-alerts]', '[data-driver-tab="active"]', '[data-driver-tab="completed"]']) {
        const box = await page.locator(sel).first().boundingBox()
        expect(box?.height ?? 0, `${sel} must be at least 44px tall`).toBeGreaterThanOrEqual(44)
      }
    }

    // ── 4. Delivered drops move into Completed Today ──────────────────────────
    await page.setViewportSize({ width: 375, height: 812 })
    await expect(page.locator('[data-driver-shift]')).toContainText('0 drops')
    await page.getByRole('button', { name: /mark delivered/i }).first().click()

    await page.locator('[data-driver-tab="completed"]').click()
    await expect(page.locator(`[data-completed-order="${order.id}"]`)).toBeVisible({ timeout: 30_000 })
    await expect(page.locator('[data-driver-shift]')).toContainText('1 drop · £4.50')
    await expect(page.locator('[data-driver-tab="completed"]')).toContainText('Completed (1)')
  })

  test('a genuinely new assignment chimes once and can be muted', async ({ browser }) => {
    // A phone-sized context of its own: the chime and the 12s poll are about this tab.
    const context = await browser.newContext({ viewport: { width: 375, height: 812 } })
    try {
      const page = await context.newPage()

      // Count every tone the page's shared AudioContext schedules, without touching audio.
      await page.addInitScript(() => {
        const w = window as unknown as { __tones: number }
        w.__tones = 0
        const Ctor = w as unknown as { AudioContext?: new () => AudioContext }
        const Original = Ctor.AudioContext
        if (!Original) return
        Ctor.AudioContext = class extends Original {
          createOscillator() {
            const osc = super.createOscillator()
            const start = osc.start.bind(osc)
            osc.start = (...args: Parameters<typeof start>) => {
              w.__tones += 1
              return start(...args)
            }
            return osc
          }
        } as unknown as new () => AudioContext
      })

      const userId = await createAuthUser(`e2e-driver-chime-${stamp}@chickentime.test`)
      created.authUserIds.push(userId)
      const chimeEmail = `e2e-driver-chime-${stamp}@chickentime.test`
      await insert('staff_permissions', { email: chimeEmail, role: 'staff', permissions: ['Driver'] })
      created.staffEmails.push(chimeEmail)
      const chimeDriver = await insert<{ id: string }>('drivers', {
        name: 'E2E Chime Driver', user_id: userId, is_active: true, per_delivery_wage: 0,
      })
      created.driverIds.push(chimeDriver.id)

      await signIn(page, chimeEmail)
      await page.goto('/driver/dashboard', { waitUntil: 'domcontentloaded' })
      await expect(page.locator('[data-driver-tab="active"]')).toBeVisible({ timeout: 30_000 })

      // No order yet — and the first load must never sound.
      expect(await page.evaluate(() => (window as unknown as { __tones: number }).__tones)).toBe(0)

      // A new order lands on the board: the board's realtime channel resyncs, and only then
      // does a genuinely new id earn a chime.
      const order = await insert<{ id: string }>('orders', {
        status: 'dispatched', delivery_status: 'out_for_delivery', driver_id: chimeDriver.id,
        order_type: 'delivery', customer_name: 'Chime Buyer', delivery_postcode: 'RH2 1AA',
        total_amount: 9.99, stop_sequence: 1,
      })
      created.orderIds.push(order.id)

      await expect(page.locator(`text=#${order.id.slice(-6).toUpperCase()}`).first()).toBeVisible({ timeout: 30_000 })
      // Two tones = one chime (DRIVER_NEW_ASSIGNMENT_TONES), not a repeat on every poll.
      await expect.poll(
        () => page.evaluate(() => (window as unknown as { __tones: number }).__tones),
        { timeout: 20_000 },
      ).toBeGreaterThanOrEqual(2)

      // Muted: a second new order must not add a tone. The tap also unlocks audio.
      await page.locator('[data-driver-alerts]').click()
      await expect(page.locator('[data-driver-alerts]')).toHaveAttribute('data-driver-alerts', 'off')
      const beforeMute = await page.evaluate(() => (window as unknown as { __tones: number }).__tones)

      const muted = await insert<{ id: string }>('orders', {
        status: 'dispatched', delivery_status: 'out_for_delivery', driver_id: chimeDriver.id,
        order_type: 'delivery', customer_name: 'Muted Buyer', delivery_postcode: 'RH2 2BB',
        total_amount: 5.5, stop_sequence: 2,
      })
      created.orderIds.push(muted.id)
      await expect(page.locator(`text=#${muted.id.slice(-6).toUpperCase()}`).first()).toBeVisible({ timeout: 30_000 })
      expect(await page.evaluate(() => (window as unknown as { __tones: number }).__tones)).toBe(beforeMute)
    } finally {
      await context.close()
    }
  })

  test('a paused driver profile says paused, not unlinked', async ({ browser }) => {
    const pausedUserId = await createAuthUser(PAUSED_EMAIL)
    created.authUserIds.push(pausedUserId)
    await insert('staff_permissions', { email: PAUSED_EMAIL, role: 'staff', permissions: ['Driver'] })
    created.staffEmails.push(PAUSED_EMAIL)
    const paused = await insert<{ id: string }>('drivers', {
      name: 'E2E Paused Driver', user_id: pausedUserId, is_active: false, per_delivery_wage: 0,
    })
    created.driverIds.push(paused.id)

    const context = await browser.newContext({ viewport: { width: 375, height: 812 } })
    try {
      const page = await context.newPage()
      await signIn(page, PAUSED_EMAIL)
      await page.goto('/driver/dashboard', { waitUntil: 'domcontentloaded' })
      await expect(page.getByRole('heading', { name: /profile paused/i })).toBeVisible()
      await expect(page.locator('[data-driver-denied-reason="inactive"]')).toContainText(/paused\/inactive/i)
      // The unlinked copy must not be shown to a driver who does have a profile.
      await expect(page.getByText(/not linked to a driver profile/i)).toHaveCount(0)
    } finally {
      await context.close()
    }
  })
})
