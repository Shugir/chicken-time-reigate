import { test, expect, type Page } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'
import Stripe from 'stripe'
import { readFileSync } from 'node:fs'

/**
 * The Kitchen Display's real Accept / Reject routes, against the local stack.
 *
 * `kitchen-acceptance.spec.ts` stubs these endpoints and tests the UI. This spec
 * does the opposite: it signs in as a staff account holding the `Kitchen`
 * permission, seeds an order, and calls the real routes — so the Stripe
 * capture/release and the status transitions are actually exercised.
 *
 * Skips unless the local stack, a test-mode Stripe key, and staff credentials
 * are all available.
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
const SECRET = env.STRIPE_SECRET_KEY
const LOCAL = env.NEXT_PUBLIC_SUPABASE_URL
const SERVICE = env.SUPABASE_SERVICE_ROLE_KEY

const EMAIL    = process.env.E2E_KITCHEN_EMAIL ?? process.env.E2E_ADMIN_EMAIL
const PASSWORD = process.env.E2E_KITCHEN_PASSWORD ?? process.env.E2E_ADMIN_PASSWORD

const ready = Boolean(SECRET?.startsWith('sk_test_') && LOCAL && SERVICE && EMAIL && PASSWORD)
test.skip(!ready, 'needs local Supabase, a test-mode Stripe key and E2E_KITCHEN_EMAIL/PASSWORD')

const db = createClient(LOCAL!, SERVICE!, { auth: { persistSession: false } })
const stripe = new Stripe(SECRET!, { apiVersion: '2026-05-27.dahlia' })

/** A genuine manual-capture hold: the card is authorised, nothing is taken. */
async function mintHold(amount = 2599): Promise<string> {
  const intent = await stripe.paymentIntents.create({
    amount,
    currency: 'gbp',
    capture_method: 'manual',
    payment_method: 'pm_card_visa',
    confirm: true,
    automatic_payment_methods: { enabled: true, allow_redirects: 'never' },
  })
  if (intent.status !== 'requires_capture') throw new Error(`expected a hold, got ${intent.status}`)
  return intent.id
}

async function seedIncoming(over: Record<string, unknown> = {}): Promise<{ id: string; intent: string }> {
  const intent = await mintHold()
  const { data, error } = await db
    .from('orders')
    .insert({
      status: 'pending_approval',
      order_type: 'delivery',
      total_amount: 25.99,
      customer_name: 'E2E Kitchen',
      stripe_payment_intent_id: intent,
      ...over,
    })
    .select('id')
    .single()
  if (error || !data) throw new Error(`seed failed: ${error?.message}`)
  return { id: data.id as string, intent }
}

async function orderOf(id: string) {
  const { data } = await db
    .from('orders')
    .select('status, accepted_at, rejection_reason')
    .eq('id', id)
    .single()
  return data as { status: string; accepted_at: string | null; rejection_reason: string | null } | null
}

async function cleanup(id: string) {
  await db.from('orders').delete().eq('id', id)
}

async function signIn(page: Page) {
  await page.goto('/sign-in')
  await page.getByLabel(/email/i).first().fill(EMAIL!)
  await page.getByLabel(/password/i).first().fill(PASSWORD!)
  await page.getByRole('button', { name: /sign in/i }).first().click()
  await page.waitForURL((url) => !url.pathname.startsWith('/sign-in'), { timeout: 20_000 })
}

test.describe('Kitchen accept / reject (real routes)', () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page)
  })

  test('Accept captures the authorised card and moves the order to preparing', async ({ page }) => {
    const { id, intent } = await seedIncoming()
    try {
      const res = await page.request.post(`/api/kitchen/orders/${id}/accept`)
      expect(res.status()).toBe(200)
      expect((await res.json()).outcome).toBe('captured')

      const order = await orderOf(id)
      expect(order?.status).toBe('preparing')
      expect(order?.accepted_at).toBeTruthy()

      // The money really moved.
      const after = await stripe.paymentIntents.retrieve(intent)
      expect(after.status).toBe('succeeded')
    } finally {
      await cleanup(id)
    }
  })

  test('a second Accept is refused instead of capturing twice', async ({ page }) => {
    const { id } = await seedIncoming()
    try {
      expect((await page.request.post(`/api/kitchen/orders/${id}/accept`)).status()).toBe(200)
      const again = await page.request.post(`/api/kitchen/orders/${id}/accept`)
      expect(again.status()).toBe(409)
      expect((await orderOf(id))?.status).toBe('preparing')
    } finally {
      await cleanup(id)
    }
  })

  test('Reject releases the hold, records the reason and cancels the order', async ({ page }) => {
    const { id, intent } = await seedIncoming()
    try {
      const res = await page.request.post(`/api/kitchen/orders/${id}/reject`, {
        data: { reason: 'Out of chicken' },
      })
      expect(res.status()).toBe(200)

      const order = await orderOf(id)
      expect(order?.status).toBe('cancelled')
      expect(order?.rejection_reason).toBe('Out of chicken')

      // The customer's money is released, not taken.
      const after = await stripe.paymentIntents.retrieve(intent)
      expect(after.status).toBe('canceled')
    } finally {
      await cleanup(id)
    }
  })

  test('Reject without a reason still records a readable one', async ({ page }) => {
    const { id } = await seedIncoming()
    try {
      expect((await page.request.post(`/api/kitchen/orders/${id}/reject`)).status()).toBe(200)
      expect((await orderOf(id))?.rejection_reason).toBe('Not accepted by the shop')
    } finally {
      await cleanup(id)
    }
  })

  test('Accept refuses an order that never authorised a card', async ({ page }) => {
    const { data } = await db
      .from('orders')
      .insert({ status: 'pending_approval', order_type: 'delivery', total_amount: 9.99, customer_name: 'E2E No Hold' })
      .select('id')
      .single()
    const id = data!.id as string
    try {
      const res = await page.request.post(`/api/kitchen/orders/${id}/accept`)
      expect(res.status()).toBe(409)
      expect(await orderOf(id)).toMatchObject({ status: 'pending_approval' })
    } finally {
      await cleanup(id)
    }
  })

  test('an unauthorised caller is forbidden', async ({ page }) => {
    // A fresh context with no session cookie at all.
    const anon = await page.context().browser()!.newContext()
    const { id } = await seedIncoming()
    try {
      const res = await anon.request.post(`/api/kitchen/orders/${id}/accept`)
      expect(res.status()).toBe(403)
      expect(await orderOf(id)).toMatchObject({ status: 'pending_approval' })
    } finally {
      await anon.close()
      await cleanup(id)
    }
  })
})
