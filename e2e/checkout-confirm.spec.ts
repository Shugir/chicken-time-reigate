import { test, expect } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'
import Stripe from 'stripe'
import { readFileSync } from 'node:fs'

/**
 * `/api/checkout/confirm` end to end against the local stack.
 *
 * Unlike the other specs this one does NOT stub the API: the whole point of the
 * route is that it re-reads a real Checkout Session from Stripe and applies the
 * real status transition against Supabase. So it seeds an order row, mints a
 * genuine sandbox session, and asserts the row afterwards.
 *
 * Skips unless the local stack is reachable and a test-mode Stripe key exists.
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

const ready = Boolean(SECRET?.startsWith('sk_test_') && LOCAL && SERVICE)
test.skip(!ready, 'needs a test-mode STRIPE_SECRET_KEY and local Supabase keys')

const db = createClient(LOCAL!, SERVICE!, { auth: { persistSession: false } })
const stripe = new Stripe(SECRET!, { apiVersion: '2026-05-27.dahlia' })

/**
 * A real sandbox Checkout Session for this order. It stays `unpaid` until a
 * customer submits payment; the confirm route is exercised against that real
 * state. Ownership is checked before authorisation, so an unpaid session is
 * still the right fixture for the mismatch case.
 */
async function mintSession(orderId: string): Promise<string> {
  const session = await stripe.checkout.sessions.create({
    mode: 'payment',
    line_items: [{ price_data: { currency: 'gbp', unit_amount: 2599, product_data: { name: 'E2E meal' } }, quantity: 1 }],
    metadata: { orderId },
    success_url: `${BASE}/track/${orderId}?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${BASE}/order?canceled=true`,
  })
  return session.id
}

async function seedOrder(over: Record<string, unknown> = {}): Promise<string> {
  const { data, error } = await db
    .from('orders')
    .insert({
      status: 'pending',
      order_type: 'delivery',
      total_amount: 25.99,
      customer_name: 'E2E Confirm',
      ...over,
    })
    .select('id')
    .single()
  if (error || !data) throw new Error(`seed failed: ${error?.message}`)
  return data.id as string
}

async function statusOf(orderId: string): Promise<string | null> {
  const { data } = await db.from('orders').select('status').eq('id', orderId).single()
  return (data?.status as string) ?? null
}

const BASE = process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:3210'

const confirm = (body: unknown) =>
  fetch(`${BASE}/api/checkout/confirm`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

test.describe('POST /api/checkout/confirm', () => {
  test('rejects a body without the two ids', async () => {
    expect((await confirm({})).status).toBe(400)
    const partial = await confirm({ orderId: '00000000-0000-0000-0000-000000000000' })
    expect(partial.status).toBe(400)
    expect((await partial.json()).reason).toBe('bad_request')
  })

  test('answers 404 for a session Stripe does not know', async () => {
    const orderId = await seedOrder()
    try {
      const res = await confirm({ orderId, sessionId: 'cs_test_does_not_exist_000' })
      expect(res.status).toBe(404)
      expect((await res.json()).reason).toBe('session_not_found')
      // Nothing moved.
      expect(await statusOf(orderId)).toBe('pending')
    } finally {
      await db.from('orders').delete().eq('id', orderId)
    }
  })

  test('answers 409 when the session belongs to a different order', async () => {
    const mine = await seedOrder()
    const theirs = await seedOrder()
    try {
      const sessionId = await mintSession(theirs)
      const res = await confirm({ orderId: mine, sessionId })
      expect(res.status).toBe(409)
      expect((await res.json()).reason).toBe('session_mismatch')
      expect(await statusOf(mine)).toBe('pending')
      expect(await statusOf(theirs)).toBe('pending')
    } finally {
      await db.from('orders').delete().in('id', [mine, theirs])
    }
  })

  test('a real, unpaid Checkout Session is refused and the order stays put', async () => {
    // A genuine sandbox session that the customer has not paid. Stripe reports it
    // `unpaid`, so the route must not advance the order — this is the exact case
    // the old code got wrong by answering 503 for everything.
    const orderId = await seedOrder()
    try {
      const session = await stripe.checkout.sessions.create({
        mode: 'payment',
        line_items: [{ price_data: { currency: 'gbp', unit_amount: 2599, product_data: { name: 'E2E meal' } }, quantity: 1 }],
        metadata: { orderId },
        success_url: `${BASE}/track/${orderId}?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${BASE}/order?canceled=true`,
      })
      expect(session.payment_status).toBe('unpaid')

      const res = await confirm({ orderId, sessionId: session.id })
      expect(res.status).toBe(409)
      expect((await res.json()).reason).toBe('not_authorised')
      expect(await statusOf(orderId)).toBe('pending')
    } finally {
      await db.from('orders').delete().eq('id', orderId)
    }
  })

  test('the /track redirect posts the session id once and strips it', async ({ page }) => {
    // The browser half of the redirect flow. Payment confirmation itself is covered
    // by the unit tests plus the contract tests above; reaching a `paid` Stripe
    // session requires driving the hosted card page, which no headless spec should do.
    const orderId = await seedOrder()
    try {
      const session = await stripe.checkout.sessions.create({
        mode: 'payment',
        line_items: [{ price_data: { currency: 'gbp', unit_amount: 2599, product_data: { name: 'E2E meal' } }, quantity: 1 }],
        metadata: { orderId },
        success_url: `${BASE}/track/${orderId}?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${BASE}/order?canceled=true`,
      })

      let posted = 0
      page.on('request', (req) => {
        if (req.url().includes('/api/checkout/confirm') && req.method() === 'POST') posted += 1
      })

      await page.goto(`/track/${orderId}?session_id=${session.id}`)
      await expect(page.getByRole('heading', { name: /Order\s*#/i })).toBeVisible()

      // Exactly one confirmation, and the id is removed so a reload cannot resend it.
      await expect.poll(() => posted, { timeout: 20_000 }).toBe(1)
      await expect.poll(() => new URL(page.url()).searchParams.has('session_id')).toBe(false)

      await page.reload()
      await expect(page.getByRole('heading', { name: /Order\s*#/i })).toBeVisible()
      expect(posted).toBe(1)
    } finally {
      await db.from('orders').delete().eq('id', orderId)
    }
  })
})
