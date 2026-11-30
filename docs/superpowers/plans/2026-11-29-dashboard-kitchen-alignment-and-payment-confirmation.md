# Dashboard/Kitchen Alignment, Payment Confirmation, Self-Hosted Fonts — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the Dashboard "To accept" counter agree with the Kitchen Display, make paid orders leave `pending` without a Stripe webhook, and remove every `fonts.googleapis.com` request.

**Architecture:** Each change gets a pure, unit-tested module under `lib/` and a thin route that owns only side effects — the pattern already used by `lib/kitchen/webhook-transition.ts`, `lib/kitchen/accept.ts` and `lib/kitchen/stripe-capture.ts`. The webhook and the new confirmation path both call one shared status-transition function so they cannot drift.

**Tech Stack:** Next.js 16 (App Router), React 19, TypeScript, Tailwind v4, Supabase (local), Stripe Node SDK, Vitest, Playwright.

**Spec:** The user's message of 2026-11-29 (three numbered issues). No separate spec file exists.

**Local-only guardrails (from `AGENTS.md`):** never touch `*.supabase.co`, never deploy, never push, never edit `.env*`. Do not change the `/api/checkout` `items[]` payload shape or the public `/api/track` contract.

---

## Global Constraints

- Status names come from the `order_status` enum: `pending`, `pending_approval`, `preparing`, `ready`, `dispatched`, `delivered`, `cancelled`. `pending_approval` is added by `supabase/migrations/20261128000000_kitchen_acceptance.sql`, so it already exists.
- Product rule, verbatim from `lib/kitchen/webhook-transition.ts`: payment `paid` → `preparing`; anything else (authorised hold) → `pending_approval`.
- Denormalised rule, verbatim from `lib/kitchen/accept.ts`: `INCOMING_STATUS = 'pending_approval'`, `ACCEPTED_STATUS = 'preparing'`.
- The existing idempotency mechanism is `.update(...).eq('id', id).eq('status', 'pending')` — a conditional update, no new column.
- CSS variable names, unchanged: `--font-geist-sans`, `--font-geist-mono`, `--font-inter`, and for the page that owns it, `--font-oswald`.
- Every new pure module lives in `lib/`, gets a co-located `*.test.ts`, and runs under the existing `vitest.config.ts` (`environment: 'node'`).

## Review Focus

- Paying twice / capturing twice: both the webhook and the redirect call the same conditional update; a second call must be a no-op, and neither path may capture.
- A session belonging to a different order: verifying by `metadata.orderId` alone lets anyone pay nothing and advance someone else's order. The stored `orders.stripe_session_id` must match.
- Money is required — except in under-development `NODE_ENV=development`: a browser-supplied `orderId` must never advance an unpaid order.
- Manual capture ON (the local default): the session reports `unpaid` with `payment_status` `unpaid` even after a successful card authorisation. The confirmation must accept that as "authorised", not as "not paid".
- Fonts: the page must render with zero requests to `fonts.googleapis.com`, while `font-heading`/`font-sans` keep resolving to Inter/Geist.

---

### Task 1: Dashboard "To accept" counts `pending_approval`

**Files:**
- Create: `lib/admin/pipeline.ts`
- Test: `lib/admin/pipeline.test.ts`
- Modify: `app/api/admin/dashboard/route.ts:23,81-90`
- Modify: `app/admin/dashboard/page.tsx:31,196,200-206,243-263`
- Modify: `app/admin/dashboard/page.tsx` `Pipeline` type where it declares `unassigned_deliveries`

**Interfaces:**
- Produces: `PIPELINE_STATUSES: readonly string[]`, `countPipeline(rows: { status: string }[]): Pipeline`, `type Pipeline = { pending_approval: number; preparing: number; ready: number; dispatched: number; delivered: number; failed: number }`, `ACTIVE_STATUSES: Set<string>`.

- [ ] **Step 1: Write the failing test** — `lib/admin/pipeline.test.ts`

```ts
import { describe, it, expect } from 'vitest'
import { countPipeline } from './pipeline'

describe('countPipeline', () => {
  it('counts an authorised order awaiting the shop under pending_approval', () => {
    expect(countPipeline([{ status: 'pending_approval' }]).pending_approval).toBe(1)
  })

  it('does not count an unpaid checkout as a decision waiting for the shop', () => {
    // `pending` is an abandoned checkout whose card was never authorised; the
    // kitchen does not show it, so the dashboard must not claim it is waiting either.
    expect(countPipeline([{ status: 'pending' }]).pending_approval).toBe(0)
  })

  it('counts one order per status across a mixed queue', () => {
    const counts = countPipeline([
      { status: 'pending_approval' },
      { status: 'preparing' },
      { status: 'ready' },
      { status: 'dispatched' },
      { status: 'delivered' },
    ])
    expect(counts).toEqual({
      pending_approval: 1, preparing: 1, ready: 1, dispatched: 1, delivered: 1, failed: 0,
    })
  })

  it('ignores a status the pipeline does not track', () => {
    expect(countPipeline([{ status: 'cancelled' }]).pending_approval).toBe(0)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run lib/admin/pipeline.test.ts`
Expected: FAIL — `Failed to resolve import "./pipeline"`.

- [ ] **Step 3: Implement** `lib/admin/pipeline.ts`

```ts
// The live pipeline the dashboard renders. `pending_approval` — not `pending` — is the
// one status a human has to act on, because the kitchen only lists authorised orders.
export const PIPELINE_STATUSES = ['pending_approval', 'preparing', 'ready', 'dispatched', 'delivered'] as const

export interface Pipeline {
  pending_approval: number
  preparing: number
  ready: number
  dispatched: number
  delivered: number
  failed: number
}

export function countPipeline(rows: { status: string }[]): Pipeline {
  const counts: Pipeline = { pending_approval: 0, preparing: 0, ready: 0, dispatched: 0, delivered: 0, failed: 0 }
  for (const row of rows) {
    if (row.status in counts) counts[row.status as keyof Pipeline] += 1
  }
  return counts
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run lib/admin/pipeline.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Wire the route** — `app/api/admin/dashboard/route.ts`

Delete the inline `pipeline` object (lines 82-85) and import from the new module:

```ts
import { countPipeline } from '@/lib/admin/pipeline'
...
const pipeline = countPipeline(today)
```

- [ ] **Step 6: Wire the page** — `app/admin/dashboard/page.tsx`

Change the `Pipeline` type (`pending: number` → `pending_approval: number`). Then change every read:

- `const pending = data?.pipeline.pending ?? 0` → `data?.pipeline.pending_approval ?? 0`
- tile `{ key: 'pending', ... count: data.pipeline.pending ... }` → `{ key: 'pending_approval', ... count: data.pipeline.pending_approval ... }`
- the `Needs attention` banner keeps using the local `pending` variable, so it now reads the corrected number.

- [ ] **Step 7: Verify**

Run: `npx tsc --noEmit` and `npx eslint app/admin/dashboard/page.tsx app/api/admin/dashboard/route.ts lib/admin/pipeline.ts lib/admin/pipeline.test.ts`
Expected: exit 0.

- [ ] **Step 8: Commit**

```bash
git add lib/admin/pipeline.ts lib/admin/pipeline.test.ts app/api/admin/dashboard/route.ts app/admin/dashboard/page.tsx
git commit -m "fix(dashboard): count pending_approval in the To accept pipeline"
```

---

### Task 2: Shared paid-order transition

**Files:**
- Modify: `lib/kitchen/webhook-transition.ts`
- Test: `lib/kitchen/webhook-transition.test.ts`

**Interfaces:**
- Consumes: existing `statusForPaidOrder`, `shouldApplyPaidTransition`, `paymentIntentIdOf`.
- Produces: `type StatusUpdater = (orderId: string, update: { status: string; stripe_payment_intent_id?: string }) => PromiseLike<{ data: unknown } | null> | { data: unknown } | null`, and `applyPaidTransition(session: PaidSession, update: StatusUpdater): Promise<string | null>` returning the order id when a transition was attempted, `null` when there was nothing to apply.

- [ ] **Step 1: Write the failing test** — append to `lib/kitchen/webhook-transition.test.ts`

```ts
import { applyPaidTransition } from './webhook-transition'

describe('applyPaidTransition', () => {
  it('writes the paid status and the payment intent in one update', async () => {
    const calls: Array<{ id: string; update: Record<string, unknown> }> = []
    const applied = await applyPaidTransition(session(), async (id, update) => {
      calls.push({ id, update })
      return { data: null }
    })

    expect(applied).toBe('order-1')
    expect(calls).toEqual([
      { id: 'order-1', update: { status: 'preparing', stripe_payment_intent_id: 'pi_test_123' } },
    ])
  })

  it('writes the authorised-but-uncaptured status for a manual-capture session', async () => {
    let written: Record<string, unknown> | undefined
    await applyPaidTransition(
      session({ payment_status: 'unpaid', metadata: { orderId: 'order-2' } }),
      async (_id, update) => { written = update },
    )
    expect(written).toEqual({ status: 'pending_approval', stripe_payment_intent_id: 'pi_test_123' })
  })

  it('does not write when the session belongs to no order', async () => {
    let touched = false
    const applied = await applyPaidTransition(session({ metadata: {} }), async () => { touched = true })
    expect(applied).toBeNull()
    expect(touched).toBe(false)
  })

  it('still applies a fully discounted order that needs no payment', async () => {
    let written: Record<string, unknown> | undefined
    await applyPaidTransition(
      session({ payment_status: 'no_payment_required', payment_intent: null }),
      async (_id, update) => { written = update },
    )
    expect(written).toEqual({ status: 'preparing' })
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run lib/kitchen/webhook-transition.test.ts`
Expected: FAIL — `applyPaidTransition is not a function` (or no export).

- [ ] **Step 3: Implement** in `lib/kitchen/webhook-transition.ts`

```ts
export type StatusUpdater = (
  orderId: string,
  update: { status: string; stripe_payment_intent_id?: string },
) => PromiseLike<{ data: unknown } | null | undefined> | { data: unknown } | null | undefined

/**
 * The one place a completed session becomes an order status. Both the webhook and
 * the redirect confirmation call this, so the two paths cannot drift apart.
 * The caller owns the "only if still pending" guard, which is what makes it idempotent.
 */
export async function applyPaidTransition(session: PaidSession, update: StatusUpdater): Promise<string | null> {
  const orderId = shouldApplyPaidTransition(session)
  if (!orderId) return null
  const paymentIntentId = paymentIntentIdOf(session)
  await update(orderId, {
    status: statusForPaidOrder(session.payment_status ?? 'unpaid'),
    ...(paymentIntentId && { stripe_payment_intent_id: paymentIntentId }),
  })
  return orderId
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run lib/kitchen/webhook-transition.test.ts`
Expected: PASS (all pre-existing + 4 new tests).

- [ ] **Step 5: Refactor the webhook onto it** — `app/api/webhook/route.ts`

Replace the inline block with:

```ts
if (event.type === 'checkout.session.completed') {
  await applyPaidTransition(event.data.object as unknown as PaidSession, (orderId, update) =>
    supabaseAdmin.from('orders').update(update).eq('id', orderId).eq('status', 'pending'),
  )
}
```

Keep the existing comment about idempotency. Behaviour is unchanged: the update still only fires for an order in `pending`.

- [ ] **Step 6: Verify**

Run: `npx vitest run lib/kitchen/webhook-transition.test.ts && npx tsc --noEmit`
Expected: PASS, exit 0.

- [ ] **Step 7: Commit**

```bash
git add lib/kitchen/webhook-transition.ts lib/kitchen/webhook-transition.test.ts app/api/webhook/route.ts
git commit -m "refactor(stripe): share the paid-order transition between webhook and confirmation"
```

---

### Task 3: Server-side confirmation rules

**Files:**
- Create: `lib/checkout/confirmation.ts`
- Test: `lib/checkout/confirmation.test.ts`

**Interfaces:**
- Consumes: `PaidSession` from `@/lib/kitchen/webhook-transition`.
- Produces:
  - `type EditablePaidSession = PaidSession & { id: string }`
  - `interface ConfirmableOrder { id: string; status: string; stripe_session_id: string | null }`
  - `type ConfirmDecision = { ok: true; orderId: string } | { ok: false; reason: 'not_found' | 'already_decided' | 'session_mismatch' | 'not_authorised' | 'stripe_unavailable'; message: string }`
  - `decideConfirmation(input: { order: ConfirmableOrder | null; session: EditablePaidSession; nodeEnv: string | undefined }): ConfirmDecision`
  - `statusForConfirmedSession(paymentStatus: string, nodeEnv: string | undefined): string` — `preparing` only when `payment_status === 'paid'`; `preparing` in `nodeEnv === 'development'`; otherwise `pending_approval`.

- [ ] **Step 1: Write the failing test** — `lib/checkout/confirmation.test.ts`

```ts
import { describe, it, expect } from 'vitest'
import { decideConfirmation, statusForConfirmedSession } from './confirmation'

const order = { id: 'order-1', status: 'pending', stripe_session_id: 'cs_test_1' }
const session = {
  id: 'cs_test_1',
  payment_status: 'unpaid',
  payment_intent: 'pi_1',
  metadata: { orderId: 'order-1' },
}

describe('decideConfirmation', () => {
  it('confirms the order the session was created for', () => {
    expect(decideConfirmation({ order, session, nodeEnv: 'production' })).toMatchObject({ ok: true, orderId: 'order-1' })
  })

  it('refuses when the order does not exist', () => {
    expect(decideConfirmation({ order: null, session, nodeEnv: 'production' }).ok).toBe(false)
  })

  it('refuses a session created for a different order', () => {
    // Without this, anyone holding a session id could advance another order.
    const other = { ...session, metadata: { orderId: 'order-2' } }
    const decision = decideConfirmation({ order, session: other, nodeEnv: 'production' })
    expect(decision).toMatchObject({ ok: false, reason: 'session_mismatch' })
  })

  it('refuses when the stored session id differs', () => {
    const decision = decideConfirmation({ order: { ...order, stripe_session_id: 'cs_test_9' }, session, nodeEnv: 'production' })
    expect(decision).toMatchObject({ ok: false, reason: 'session_mismatch' })
  })

  it('refuses when the order already moved past pending', () => {
    const decision = decideConfirmation({ order: { ...order, status: 'preparing' }, session, nodeEnv: 'production' })
    expect(decision).toMatchObject({ ok: false, reason: 'already_decided' })
  })

  it('does not let an unpaid order advance outside development', () => {
    const decision = decideConfirmation({ order, session, nodeEnv: 'production' })
    expect(decision).toMatchObject({ ok: false, reason: 'not_authorised' })
  })

  it('accepts an unpaid order in development, where no Stripe key is configured', () => {
    expect(decideConfirmation({ order, session, nodeEnv: 'development' })).toMatchObject({ ok: true })
  })

  it('accepts an order whose card authorisation succeeded under manual capture', () => {
    // A successful authorisation on a manual-capture intent leaves the session `unpaid`.
    const authorised = { ...session, payment_intent: { id: 'pi_1', status: 'requires_capture' } }
    expect(decideConfirmation({ order, session: authorised, nodeEnv: 'production' })).toMatchObject({ ok: true })
  })
})

describe('statusForConfirmedSession', () => {
  it('sends a captured payment straight to the kitchen', () => {
    expect(statusForConfirmedSession('paid', 'production')).toBe('preparing')
  })

  it('holds an authorised-but-uncaptured payment for the shop', () => {
    expect(statusForConfirmedSession('unpaid', 'production')).toBe('pending_approval')
  })

  it('treats a fully discounted order as paid', () => {
    expect(statusForConfirmedSession('no_payment_required', 'production')).toBe('preparing')
  })

  it('auto-accepts in development so a local demo reaches the kitchen', () => {
    expect(statusForConfirmedSession('unpaid', 'development')).toBe('preparing')
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run lib/checkout/confirmation.test.ts`
Expected: FAIL — cannot resolve `./confirmation`.

- [ ] **Step 3: Implement** `lib/checkout/confirmation.ts`

```ts
import type { PaidSession } from '@/lib/kitchen/webhook-transition'
import { ACCEPTED_STATUS, INCOMING_STATUS } from '@/lib/kitchen/accept'

export type EditablePaidSession = PaidSession & { id: string }

export interface ConfirmableOrder {
  id: string
  status: string
  stripe_session_id: string | null
}

export type ConfirmDecision =
  | { ok: true; orderId: string }
  | { ok: false; reason: 'not_found' | 'already_decided' | 'session_mismatch' | 'not_authorised' | 'stripe_unavailable'; message: string }

/** `requires_capture` is a card that was authorised and is holding money. */
function isAuthorised(session: PaidSession): boolean {
  if (session.payment_status === 'paid' || session.payment_status === 'no_payment_required') return true
  const raw = session.payment_intent
  return typeof raw === 'object' && raw !== null && (raw as { status?: string }).status === 'requires_capture'
}

/**
 * Development runs without a Stripe key, so the local Checkout stub leaves every
 * session unpaid. Auto-accepting only there keeps the demo usable without ever
 * letting a paid-on-production order skip authorisation.
 */
export function statusForConfirmedSession(paymentStatus: string, nodeEnv: string | undefined): string {
  if (paymentStatus === 'paid' || paymentStatus === 'no_payment_required') return ACCEPTED_STATUS
  return nodeEnv === 'development' ? ACCEPTED_STATUS : INCOMING_STATUS
}

export function decideConfirmation(input: {
  order: ConfirmableOrder | null
  session: EditablePaidSession
  nodeEnv: string | undefined
}): ConfirmDecision {
  const { order, session, nodeEnv } = input
  if (!order) return { ok: false, reason: 'not_found', message: 'Order not found' }
  if (order.status !== 'pending') {
    return { ok: false, reason: 'already_decided', message: 'This order has already been confirmed' }
  }
  const belongs = session.metadata?.orderId === order.id
    && (!order.stripe_session_id || order.stripe_session_id === session.id)
  if (!belongs) return { ok: false, reason: 'session_mismatch', message: 'This session does not belong to this order' }
  if (!isAuthorised(session) && nodeEnv !== 'development') {
    return { ok: false, reason: 'not_authorised', message: 'The payment has not been authorised yet' }
  }
  return { ok: true, orderId: order.id }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run lib/checkout/confirmation.test.ts`
Expected: PASS (12 tests).

- [ ] **Step 5: Commit**

```bash
git add lib/checkout/confirmation.ts lib/checkout/confirmation.test.ts
git commit -m "feat(checkout): pure confirmation rules for a paid session"
```

---

### Task 4: Session retrieval and the confirm route

**Files:**
- Modify: `lib/kitchen/stripe-adapter.ts`
- Create: `app/api/checkout/confirm/route.ts`

**Interfaces:**
- Consumes: `decideConfirmation`, `statusForConfirmedSession`, `applyPaidTransition`, `PaidSession`.
- Produces: `retrieveCheckoutSession(sessionId: string): Promise<EditablePaidSession | 'stripe_unavailable'>` exported from `lib/kitchen/stripe-adapter.ts`; `POST /api/checkout/confirm` body `{ orderId: string; sessionId: string }` → `200 { status }` or `{ ok: false, reason, message }` with `404`/`409`/`503`.

- [ ] **Step 1: Add the session retrieval to `stripe-adapter.ts`**

Follow the file's existing pattern: reuse the cached client, keep the SDK un-mocked, and return a plain, serialisable object.

```ts
export type CheckoutSessionSnapshot = {
  id: string
  payment_status: string | null
  payment_intent: string | { id: string; status?: string } | null
  metadata: Record<string, string> | null
}

/** `null` means Stripe is not configured; the caller reports that as 503. */
export async function retrieveCheckoutSession(sessionId: string): Promise<CheckoutSessionSnapshot | null> {
  const key = process.env.STRIPE_SECRET_KEY
  if (!key) return null
  livePaymentApi() // builds and caches the client; throws only on a missing key, checked above
  const session = await cached!.stripe.checkout.sessions.retrieve(sessionId)
  const raw = session.payment_intent
  return {
    id: session.id,
    payment_status: session.payment_status ?? null,
    metadata: session.metadata ?? null,
    payment_intent: typeof raw === 'string'
      ? raw
      : raw ? { id: raw.id, status: raw.status } : null,
  }
}
```

- [ ] **Step 2: Write the route** — `app/api/checkout/confirm/route.ts`

Server-only, no auth needed (the session id is the secret), but it must never trust the body for anything but ids:

```ts
import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { applyPaidTransition } from '@/lib/kitchen/webhook-transition'
import { retrieveCheckoutSession } from '@/lib/kitchen/stripe-adapter'
import { decideConfirmation, statusForConfirmedSession, type ConfirmableOrder } from '@/lib/checkout/confirmation'

export const dynamic = 'force-dynamic'

/**
 * Backstop for a missed `checkout.session.completed`: re-reads the Checkout Session
 * from Stripe and applies exactly the transition the webhook would have applied.
 * Idempotent through the same `.eq('status', 'pending')` guard, so webhook and
 * redirect can both fire without capturing or advancing anything twice.
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null)
  const orderId = typeof body?.orderId === 'string' ? body.orderId : null
  const sessionId = typeof body?.sessionId === 'string' ? body.sessionId : null
  if (!orderId || !sessionId) {
    return NextResponse.json({ ok: false, reason: 'bad_request', message: 'orderId and sessionId are required' }, { status: 400 })
  }

  const { data: order } = await supabaseAdmin
    .from('orders')
    .select('id, status, stripe_session_id')
    .eq('id', orderId)
    .maybeSingle()

  const session = await retrieveCheckoutSession(sessionId).catch(() => null)
  if (!session) {
    return NextResponse.json({ ok: false, reason: 'stripe_unavailable', message: 'Stripe is not configured' }, { status: 503 })
  }

  const decision = decideConfirmation({
    order: (order ?? null) as ConfirmableOrder | null,
    session,
    nodeEnv: process.env.NODE_ENV,
  })
  if (!decision.ok) {
    const status = decision.reason === 'not_found' ? 404 : decision.reason === 'stripe_unavailable' ? 503 : 409
    return NextResponse.json(decision, { status })
  }

  await applyPaidTransition(session, (id, update) =>
    supabaseAdmin.from('orders').update(update).eq('id', id).eq('status', 'pending'),
  )

  return NextResponse.json({
    ok: true,
    orderId,
    status: statusForConfirmedSession(session.payment_status ?? 'unpaid', process.env.NODE_ENV),
  })
}
```

- [ ] **Step 3: Verify it compiles and the suite is green**

Run: `npx tsc --noEmit && npx vitest run lib/checkout lib/kitchen`
Expected: exit 0, all pass.

- [ ] **Step 4: Commit**

```bash
git add lib/kitchen/stripe-adapter.ts app/api/checkout/confirm/route.ts
git commit -m "feat(checkout): POST /api/checkout/confirm as a webhook backstop"
```

---

### Task 5: Confirm on the Stripe redirect to `/track/[id]`

**Files:**
- Modify: `app/api/checkout/route.ts:515`
- Modify: `app/track/[id]/page.tsx:37-49`

**Interfaces:**
- Consumes: `POST /api/checkout/confirm`.
- Produces: `success_url` = `${origin}/track/${order.id}?session_id={CHECKOUT_SESSION_ID}`.

- [ ] **Step 1: Put the session id in the redirect** — `app/api/checkout/route.ts`

```ts
success_url: `${origin}/track/${order.id}?session_id={CHECKOUT_SESSION_ID}`,
```

`{CHECKOUT_SESSION_ID}` is a Stripe placeholder, replaced at redirect time. Do not URL-encode it.

- [ ] **Step 2: Confirm on mount** — `app/track/[id]/page.tsx`

Inside the existing mount effect (or a sibling effect on `[orderId]`), before refreshing:

```tsx
const sessionId = new URLSearchParams(window.location.search).get('session_id')
if (sessionId) {
  void fetch('/api/checkout/confirm', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ orderId, sessionId }),
  })
    .catch(() => null)
    .finally(() => {
      void refresh()
      // Drop the id so a reload does not resend it; the transition is already idempotent.
      window.history.replaceState(null, '', window.location.pathname)
    })
}
```

- [ ] **Step 3: Verify**

Run: `npx tsc --noEmit && npx eslint "app/track/[id]/page.tsx" app/api/checkout/route.ts`
Expected: exit 0.

- [ ] **Step 4: Commit**

```bash
git add app/api/checkout/route.ts "app/track/[id]/page.tsx"
git commit -m "feat(track): confirm the paid session when Stripe redirects back"
```

---

### Task 6: Self-hosted fonts

**Files:**
- Modify: `package.json` (adds `geist`, `@fontsource-variable/inter`)
- Modify: `app/layout.tsx:2,14-28`
- Modify: whichever page declares `--font-oswald` (found at `page.tsx:2,20-21` — resolve the real path with `Select-String -Path (Get-ChildItem -Recurse -Include *.tsx) -Pattern "next/font/google"` before editing)

**Interfaces:**
- Produces: the same three CSS variables (`--font-geist-sans`, `--font-geist-mono`, `--font-inter`), and `--font-oswald`, with zero `next/font/google` imports left in the repo.

- [ ] **Step 1: Install the local font packages**

```bash
npm install geist @fontsource-variable/inter
```

- [ ] **Step 2: Replace the three layout fonts** — `app/layout.tsx`

```tsx
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import { Inter } from "@fontsource-variable/inter";
```

The `geist` package exports expose `.variable` as `--font-geist-sans` / `--font-geist-mono`; keep writing them as `geistSans.variable` etc. so lines 14-28 become:

```tsx
const geistSans = GeistSans;
const geistMono = GeistMono;
const inter = Inter;
```

or, cleaner, delete those three consts and use the imports directly in the `<html className>` (line 83). Delete the `Inter({...})` call — `@fontsource-variable/inter` declares its family with the variable weights already covered, so the `weight: ["400","600","700","800","900"]` option goes away with it.

- [ ] **Step 3: `--font-inter` must still be defined**

`@fontsource-variable/inter` exposes the variable as `font.variable` when imported from its `/index.css` entry, but that export is not typed the way `next/font` is. If `tsc` rejects it, declare the variable explicitly on `<html>` instead:

```tsx
import "@fontsource-variable/inter";
...
<html className={`${geistSans.variable} ${geistMono.variable} [--font-inter:'Inter Variable'] h-full antialiased`}>
```

`globals.css` keeps `--font-heading: var(--font-inter)` and `h1..h6 { font-family: var(--font-inter), ... }` unchanged.

- [ ] **Step 4: Replace Oswald the same way**

Oswald is only used by one page. Add `@fontsource-variable/oswald`, import it in that page, and declare `[--font-oswald:'Oswald Variable']` on its root div in place of `${oswald.variable}`.

- [ ] **Step 5: Prove no Google dependency remains**

```bash
Select-String -Path (Get-ChildItem -Recurse -Include *.tsx,*.ts -Exclude *.test.ts | Where-Object { $_.FullName -notmatch 'node_modules|\.next' }).FullName -Pattern "next/font/google"
```

Expected: no output.

- [ ] **Step 6: Verify zero font warnings**

```bash
Remove-Item -Recurse -Force .next
npx next build 2>&1 | Select-String -Pattern "Geist|Inter|Oswald|fonts.googleapis|Failed to download"
```

Expected: no output (no warnings).

- [ ] **Step 7: Commit**

```bash
git add package.json package-lock.json app/layout.tsx app/globals.css
git add <the page that owned Oswald>
git commit -m "fix(fonts): self-host Geist, Inter and Oswald"
```

---

### Task 7: Verification gate

**Files:** none.

- [ ] **Step 1: Run the project gate in order (from `AGENTS.md`)**

```bash
npx tsc --noEmit
npx eslint lib/admin/pipeline.ts lib/admin/pipeline.test.ts lib/checkout/confirmation.ts lib/checkout/confirmation.test.ts lib/kitchen/webhook-transition.ts lib/kitchen/webhook-transition.test.ts lib/kitchen/stripe-adapter.ts app/api/admin/dashboard/route.ts app/admin/dashboard/page.tsx app/api/webhook/route.ts app/api/checkout/confirm/route.ts app/api/checkout/route.ts "app/track/[id]/page.tsx" app/layout.tsx
npx vitest run
npx next build
```

Expected: all exit 0.

- [ ] **Step 2: End-to-end check of the stuck order**

With `next dev` running and the local Supabase up, open `/track/<orderId>?session_id=<cs_...>` for an order still in `pending` and confirm `/api/track` reports `preparing` (local default `auto_accept_orders` = true).

- [ ] **Step 3: Playwright, if the change touched UI**

```bash
npx playwright test e2e/kitchen-acceptance.spec.ts
```

Expected: pass at the project's configured viewports.

- [ ] **Step 4: Update `HANDOFF.md`** with a `[test]` step recording the gate results, then commit locally. Do not push.
