import { test, expect, type APIRequestContext, type Page } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'
import Stripe from 'stripe'
import { readFileSync } from 'node:fs'

/**
 * Stacked and targeted vouchers, and who may delete them, through the real API and the real
 * local database. Nothing is stubbed. Everything it makes is removed afterwards.
 */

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
const LOCAL = env.NEXT_PUBLIC_SUPABASE_URL
const SERVICE = env.SUPABASE_SERVICE_ROLE_KEY
// It writes to the database, so only ever this machine's.
test.skip(!/^http:\/\/(127\.0\.0\.1|localhost):/.test(LOCAL ?? '') || !SERVICE, 'needs the local Supabase stack')
const db = createClient(LOCAL ?? 'http://127.0.0.1:1', SERVICE ?? 'none', { auth: { persistSession: false } })

const NAME = `e2e-stacking-${Date.now()}`
const PHONE = '07700 900321'
let serial = Math.floor(Math.random() * 1e8)
type Row = Record<string, unknown>

/** The next unused 12-digit code, the last digit being the Luhn check. */
function nextCode(): string {
  const body = `987${String(serial++ % 1e8).padStart(8, '0')}`
  const sum = [...body].reverse().reduce((s, c, i) => { const d = Number(c) * (i % 2 ? 1 : 2); return s + (d > 9 ? d - 9 : d) }, 0)
  return `${body}${(10 - (sum % 10)) % 10}`
}
async function must<T>(query: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<NonNullable<T>> {
  const { data, error } = await query
  if (error) throw new Error(error.message)
  return data as NonNullable<T>
}
/** A campaign with one code of its own. */
async function make(rules: Row) {
  const campaign = await must(db.from('voucher_campaigns').insert({ name: NAME, customer_title: 'E2E', ...rules }).select('id').single())
  const code = nextCode()
  await must(db.from('vouchers').insert({ code, campaign_id: campaign.id, expires_at: new Date(Date.now() + 86_400_000).toISOString() }).select('id').single())
  return { code, campaignId: campaign.id as string }
}
const reservedOf = async (codes: string[]) =>
  Object.fromEntries((await must(db.from('vouchers').select('code, uses_count, reserved_count').in('code', codes))).map((v) => [v.code, `${v.uses_count}/${v.reserved_count}`]))

let item: { id: string; name: string; price: number }
let other: { id: string }

test.beforeAll(async () => {
  const items = await must(db.from('menu_items').select('id, name, price').eq('is_available', true).gte('price', 4).order('price').limit(2))
  item = { ...items[0], price: Number(items[0].price) } as typeof item
  other = items[1] as typeof other
})
test.afterAll(async () => {
  const campaigns = (await must(db.from('voucher_campaigns').select('id').eq('name', NAME))).map((c) => c.id)
  const vouchers = (await must(db.from('vouchers').select('id').in('campaign_id', campaigns))).map((v) => v.id)
  await must(db.from('voucher_redemptions').delete().in('voucher_id', vouchers).select('id'))
  await must(db.from('orders').delete().eq('customer_name', NAME).select('id'))
  await must(db.from('vouchers').delete().in('campaign_id', campaigns).select('id'))
  await must(db.from('voucher_campaigns').delete().eq('name', NAME).select('id'))
})

const basket = (codes: string[], over: Row = {}) => ({
  items: [{ menu_item_id: item.id, name: item.name, price: item.price, quantity: 4, totalPrice: item.price * 4, extras: [], removals: [] }],
  order_type: 'pickup', customer_name: NAME, customer_phone: PHONE, customer_email: null, vouchers: codes.map((code) => ({ code, source: 'manual' })), ...over,
})
async function validate(request: APIRequestContext, codes: string[], over: Row = {}): Promise<Row[]> {
  const res = await request.post('/api/vouchers/validate', { data: basket(codes, over) })
  expect(res.status()).toBe(200)
  return (await res.json()).vouchers
}
const off = (result: Row) => (result.valid ? result.discountPence : result.reason)

test('prices stacked vouchers together, and refuses one that must be alone', async ({ request }) => {
  const [five, ten, alone] = [
    await make({ offer_type: 'fixed_cart', discount_pence: 500 }), await make({ offer_type: 'percent_cart', discount_percent: 10 }),
    await make({ offer_type: 'fixed_cart', discount_pence: 100, stackable: false }),
  ]
  const food = Math.round(item.price * 100) * 4
  const results = await validate(request, [ten.code, five.code, alone.code])
  expect(results.map(off)).toEqual([Math.round((food - 500) / 10), 500, 'not_stackable'])
  expect(results[2]).toMatchObject({ conflictsWith: 'voucher', error: 'This voucher cannot be combined with the other vouchers on this order.' })
})

test('applies all five kinds of offer only to what they are aimed at', async ({ request }) => {
  const pence = Math.round(item.price * 100)
  for (const [rules, worth] of [
    [{ offer_type: 'fixed_cart', discount_pence: 300 }, 300],
    [{ offer_type: 'percent_cart', discount_percent: 50 }, pence * 2],
    [{ offer_type: 'deal_fixed', discount_pence: 200 }, 200],
    [{ offer_type: 'deal_percent', discount_percent: 100 }, pence],
    [{ offer_type: 'free_item' }, pence],
    [{ offer_type: 'free_delivery' }, null],
  ] as [Row, number | null][]) {
    const free = rules.offer_type === 'free_item'
    const right = await make({ ...rules, applicable_item_ids: [item.id], free_item_id: free ? item.id : null })
    const wrong = await make({ ...rules, applicable_item_ids: [other.id], free_item_id: free ? other.id : null })
    const over = worth === null ? { order_type: 'delivery', postcode: 'RH2 9AE' } : {}
    const [[yes], [no]] = [await validate(request, [right.code], over), await validate(request, [wrong.code], over)]
    expect(yes, String(rules.offer_type)).toMatchObject({ valid: true, appliesTo: worth === null ? 'delivery' : 'food', ...(worth === null ? {} : { discountPence: worth }) })
    expect(String(no.reason), String(rules.offer_type)).toMatch(/^missing_(item|choice)$/)
  }
})

test('a real checkout holds every voucher or none, and an expired payment page frees them all', async ({ request }) => {
  test.skip(!env.STRIPE_SECRET_KEY?.startsWith('sk_test_') || !env.STRIPE_WEBHOOK_SECRET, 'needs test-mode Stripe keys')
  const vouchers = [await make({ offer_type: 'fixed_cart', discount_pence: 200 }), await make({ offer_type: 'percent_cart', discount_percent: 10 }), await make({ offer_type: 'deal_fixed', discount_pence: 100, applicable_item_ids: [item.id] })]
  const codes = vouchers.map((v) => v.code)
  const quoted = (await validate(request, codes)).reduce((sum, v) => sum + Number(v.discountPence), 0)

  const res = await request.post('/api/checkout', { data: basket(codes) })
  const body = await res.json()
  test.skip(/closed|not accepting|opening/i.test(body.error ?? ''), `shop closed: ${body.error}`)
  expect(res.status(), JSON.stringify(body)).toBe(200)
  const order = await must(db.from('orders').select('total_amount, discount_applied').eq('id', body.orderId).single())
  expect(Math.round(Number(order.discount_applied) * 100)).toBe(quoted)
  expect(Math.round(Number(order.total_amount) * 100)).toBe(Math.round(item.price * 100) * 4 - quoted)
  expect(await reservedOf(codes)).toEqual(Object.fromEntries(codes.map((c) => [c, '0/1'])))

  // Somebody else cannot take one of them, and does not get the free one either.
  const spare = await make({ offer_type: 'fixed_cart', discount_pence: 100 })
  const late = await request.post('/api/checkout', { data: basket([spare.code, codes[0]], { customer_phone: '07700 900654' }) })
  expect(late.status()).toBe(422)
  expect(await late.json()).toMatchObject({ reason: 'in_use', voucher_code: codes[0] })
  expect(await reservedOf([spare.code])).toEqual({ [spare.code]: '0/0' })

  const payload = JSON.stringify({ id: 'evt_e2e', object: 'event', type: 'checkout.session.expired', data: { object: { id: 'cs_e2e', object: 'checkout.session', payment_status: 'unpaid', metadata: { orderId: body.orderId, voucher: codes.join(',') } } } })
  const signature = new Stripe(env.STRIPE_SECRET_KEY).webhooks.generateTestHeaderString({ payload, secret: env.STRIPE_WEBHOOK_SECRET })
  const hook = await request.post('/api/webhook', { headers: { 'stripe-signature': signature, 'content-type': 'application/json' }, data: payload })
  expect(hook.status()).toBe(200)
  expect(await reservedOf(codes)).toEqual(Object.fromEntries(codes.map((c) => [c, '0/0'])))
})

test.describe('deleting', () => {
  const PASSWORD = 'local-e2e-only'
  const staff = (role: string) => `${NAME}-${role}@chickentime.local`
  const ids: string[] = []

  test.beforeAll(async () => {
    for (const role of ['manager', 'admin']) {
      const { data, error } = await db.auth.admin.createUser({ email: staff(role), password: PASSWORD, email_confirm: true })
      if (error) throw error
      ids.push(data.user.id)
      await must(db.from('staff_permissions').insert({ email: staff(role), user_id: data.user.id, role, permissions: ['Dashboard', 'Vouchers'] }).select('id').single())
    }
  })
  test.afterAll(async () => {
    for (const role of ['manager', 'admin']) await must(db.from('staff_permissions').delete().eq('email', staff(role)).select('id'))
    for (const id of ids) await db.auth.admin.deleteUser(id)
  })
  async function signIn(page: Page, role: string) {
    await page.goto('/sign-in', { waitUntil: 'domcontentloaded' })
    // A slow page can still be starting up, and clears what was typed before it was ready: try again.
    await expect(async () => {
      if (new URL(page.url()).pathname.startsWith('/sign-in')) {
        await page.getByLabel(/email/i).first().fill(staff(role), { timeout: 2000 })
        await page.getByLabel(/password/i).first().fill(PASSWORD, { timeout: 2000 })
        await page.getByRole('button', { name: /sign in|log in/i }).first().click({ timeout: 2000 })
      }
      await page.waitForURL((url) => !url.pathname.startsWith('/sign-in'), { timeout: 8000 })
    }).toPass({ timeout: 45_000 })
  }

  test('a manager who can open Vouchers sees no Delete and gets a 403 from every route', async ({ page }) => {
    const { code, campaignId } = await make({ offer_type: 'fixed_cart', discount_pence: 100 })
    await signIn(page, 'manager')
    expect((await page.request.get('/api/admin/vouchers/campaigns')).status()).toBe(200)
    await page.goto('/admin/vouchers')
    await expect(page.getByRole('button', { name: `Edit ${NAME}` }).first()).toBeVisible()
    await expect(page.getByRole('button', { name: /^Delete / })).toHaveCount(0)
    for (const path of [code, `campaigns/${campaignId}`, `batches/${campaignId}`, `booklets/${campaignId}`]) {
      expect((await page.request.delete(`/api/admin/vouchers/${path}`)).status(), path).toBe(403)
    }
    expect(await reservedOf([code])).toEqual({ [code]: '0/0' })
  })

  test('an admin removes an unused campaign with its codes, but not one a checkout is holding', async ({ page }) => {
    const [unused, held] = [await make({ offer_type: 'fixed_cart', discount_pence: 100 }), await make({ offer_type: 'fixed_cart', discount_pence: 100 })]
    const order = await must(db.from('orders').insert({ status: 'pending', order_type: 'pickup', total_amount: 10, customer_name: NAME }).select('id').single())
    await must(db.rpc('reserve_vouchers', {
      p_order_id: order.id, p_vouchers: [{ code: held.code, discount_pence: 100, source: 'manual' }], p_user_id: null, p_subtotal_pence: 1000, p_hold_until: new Date(Date.now() + 600_000).toISOString(),
    }))
    await signIn(page, 'admin')
    expect((await page.request.delete(`/api/admin/vouchers/campaigns/${held.campaignId}`)).status()).toBe(409)
    expect((await page.request.delete(`/api/admin/vouchers/${held.code}`)).status()).toBe(409)
    expect((await page.request.delete(`/api/admin/vouchers/campaigns/${unused.campaignId}`)).status()).toBe(200)
    expect(await reservedOf([unused.code, held.code])).toEqual({ [held.code]: '0/1' })
  })
})
