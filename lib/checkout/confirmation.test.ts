import { describe, it, expect } from 'vitest'
import { decideConfirmation, isAuthorisedSession, statusForConfirmedSession } from './confirmation'

const order = { id: 'order-1', status: 'pending', stripe_session_id: 'cs_test_1' }

const session = {
  id: 'cs_test_1',
  payment_status: 'unpaid',
  payment_intent: 'pi_1',
  metadata: { orderId: 'order-1' },
}

/** The keyless local dev fallback: no Stripe key, nothing to verify against. */
const keylessDev = { nodeEnv: 'development', hasStripeKey: false }
/** A real test-key session, verified normally even though this is local dev. */
const realStripe = { nodeEnv: 'development', hasStripeKey: true }
const production = { nodeEnv: 'production', hasStripeKey: true }

describe('decideConfirmation', () => {
  it('confirms the order the session was created for', () => {
    const paid = { ...session, payment_status: 'paid' }
    expect(decideConfirmation({ order, session: paid, ctx: production })).toMatchObject({
      ok: true,
      orderId: 'order-1',
    })
  })

  it('refuses when the order does not exist', () => {
    const paid = { ...session, payment_status: 'paid' }
    expect(decideConfirmation({ order: null, session: paid, ctx: production }).ok).toBe(false)
  })

  it('refuses a session created for a different order', () => {
    // Without this, anyone holding a session id could advance another order.
    const other = { ...session, payment_status: 'paid', metadata: { orderId: 'order-2' } }
    const decision = decideConfirmation({ order, session: other, ctx: production })
    expect(decision).toMatchObject({ ok: false, reason: 'session_mismatch' })
  })

  it('refuses when the stored session id differs', () => {
    const paid = { ...session, payment_status: 'paid' }
    const decision = decideConfirmation({
      order: { ...order, stripe_session_id: 'cs_test_9' },
      session: paid,
      ctx: production,
    })
    expect(decision).toMatchObject({ ok: false, reason: 'session_mismatch' })
  })

  it('reports a session Stripe does not recognise as session_not_found', () => {
    // The session id was made up or deleted: Stripe has nothing to say about it,
    // which is a different answer from "Stripe is not configured" (503).
    const decision = decideConfirmation({
      order,
      session: null,
      ctx: production,
    })
    expect(decision).toMatchObject({ ok: false, reason: 'session_not_found' })
  })

  it('reports a recognised session for another order as session_mismatch, not session_not_found', () => {
    // The session exists; it just is not this order's. Callers distinguish the two.
    const other = { ...session, payment_status: 'paid', metadata: { orderId: 'order-2' } }
    const decision = decideConfirmation({ order, session: other, ctx: production })
    expect(decision).toMatchObject({ ok: false, reason: 'session_mismatch' })
  })

  it('refuses when the order already moved past pending', () => {
    const paid = { ...session, payment_status: 'paid' }
    const decision = decideConfirmation({ order: { ...order, status: 'preparing' }, session: paid, ctx: production })
    expect(decision).toMatchObject({ ok: false, reason: 'already_decided' })
  })

  it('does not let an unpaid order advance when Stripe is configured', () => {
    expect(decideConfirmation({ order, session, ctx: realStripe })).toMatchObject({
      ok: false,
      reason: 'not_authorised',
    })
  })

  it('does not let an unpaid order advance in production without a key', () => {
    const noKeyProd = { nodeEnv: 'production', hasStripeKey: false }
    expect(decideConfirmation({ order, session, ctx: noKeyProd })).toMatchObject({
      ok: false,
      reason: 'not_authorised',
    })
  })

  it('accepts an unpaid order only when development has no Stripe key', () => {
    expect(decideConfirmation({ order, session, ctx: keylessDev })).toMatchObject({ ok: true })
  })

  it('accepts an order whose card authorisation succeeded under manual capture', () => {
    // A successful authorisation on a manual-capture intent leaves the session `unpaid`.
    const authorised = { ...session, payment_intent: { id: 'pi_1', status: 'requires_capture' } }
    expect(decideConfirmation({ order, session: authorised, ctx: realStripe })).toMatchObject({ ok: true })
  })
})

describe('isAuthorisedSession', () => {
  it('treats a captured payment as authorised', () => {
    expect(isAuthorisedSession({ ...session, payment_status: 'paid' })).toBe(true)
  })

  it('treats a fully discounted session as authorised', () => {
    expect(isAuthorisedSession({ ...session, payment_status: 'no_payment_required' })).toBe(true)
  })

  it('treats a manual-capture hold as authorised', () => {
    expect(isAuthorisedSession({ ...session, payment_intent: { id: 'pi_1', status: 'requires_capture' } })).toBe(true)
  })

  it('treats an unpaid session with no hold as not authorised', () => {
    expect(isAuthorisedSession(session)).toBe(false)
  })

  it('treats a failed intent as not authorised', () => {
    expect(isAuthorisedSession({ ...session, payment_intent: { id: 'pi_1', status: 'requires_payment_method' } })).toBe(false)
  })
})

describe('statusForConfirmedSession', () => {  it('sends a captured payment straight to the kitchen', () => {
    expect(statusForConfirmedSession('paid', realStripe)).toBe('preparing')
  })

  it('treats a fully discounted order as paid', () => {
    expect(statusForConfirmedSession('no_payment_required', realStripe)).toBe('preparing')
  })

  it('holds an authorised-but-uncaptured payment for the shop', () => {
    expect(statusForConfirmedSession('unpaid', realStripe)).toBe('pending_approval')
  })

  it('holds a manual-capture authorisation for the shop when auto-accept is off', () => {
    // The shop decides per order; a capture here would be money taken without review.
    expect(statusForConfirmedSession('unpaid', { ...realStripe, autoAccept: false })).toBe('pending_approval')
  })

  it('auto-accepts in keyless local development so a local demo reaches the kitchen', () => {
    expect(statusForConfirmedSession('unpaid', keylessDev)).toBe('preparing')
  })
})
