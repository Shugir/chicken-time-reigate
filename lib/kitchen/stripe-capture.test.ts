import { describe, it, expect, vi } from 'vitest'
import { settlePayment, type PaymentIntentApi, type IntentSnapshot } from './stripe-capture'

function intent(over: Partial<IntentSnapshot> = {}): IntentSnapshot {
  return {
    id: 'pi_test_123',
    status: 'requires_capture',
    capture_method: 'manual',
    amount_capturable: 2599,
    ...over,
  }
}

/**
 * A hand-written stub, not a mock of Stripe's own class: the test drives real
 * branch logic (which call gets made for which intent state) and never asserts
 * on how the Stripe SDK is called.
 */
function api(snapshot: IntentSnapshot | null) {
  return {
    retrieve: vi.fn(async () => snapshot),
    capture: vi.fn(async () => intent({ status: 'succeeded', amount_capturable: 0 })),
    cancel: vi.fn(async () => intent({ status: 'canceled', amount_capturable: 0 })),
    refund: vi.fn(async () => ({ id: 're_test_1' })),
  } satisfies PaymentIntentApi
}

describe('settlePayment on accept', () => {
  it('captures a manually-authorised hold', async () => {
    const stripe = api(intent())

    const result = await settlePayment('pi_test_123', 'accept', stripe)

    expect(result.outcome).toBe('captured')
    expect(stripe.capture).toHaveBeenCalledTimes(1)
    expect(stripe.cancel).not.toHaveBeenCalled()
  })

  it('does not capture twice when the webhook already captured it', async () => {
    const stripe = api(intent({ status: 'succeeded', amount_capturable: 0 }))

    const result = await settlePayment('pi_test_123', 'accept', stripe)

    expect(result.outcome).toBe('already_captured')
    expect(stripe.capture).not.toHaveBeenCalled()
  })

  it('treats an auto-captured intent as already paid', async () => {
    const stripe = api(intent({ capture_method: 'automatic', status: 'succeeded' }))

    const result = await settlePayment('pi_test_123', 'accept', stripe)

    expect(result.outcome).toBe('already_captured')
    expect(stripe.capture).not.toHaveBeenCalled()
  })

  it('refuses to cook food whose authorisation already expired', async () => {
    const stripe = api(intent({ status: 'canceled', amount_capturable: 0 }))

    const result = await settlePayment('pi_test_123', 'accept', stripe)

    expect(result.outcome).toBe('uncapturable')
    expect(stripe.capture).not.toHaveBeenCalled()
  })

  it('treats a missing intent as uncapturable rather than crashing', async () => {
    const stripe = api(null)

    const result = await settlePayment('pi_test_123', 'accept', stripe)

    expect(result.outcome).toBe('uncapturable')
  })
})

describe('settlePayment on reject', () => {
  it('cancels an uncaptured hold so the money returns at once', async () => {
    const stripe = api(intent())

    const result = await settlePayment('pi_test_123', 'reject', stripe)

    expect(result.outcome).toBe('released')
    expect(stripe.cancel).toHaveBeenCalledTimes(1)
    expect(stripe.refund).not.toHaveBeenCalled()
  })

  it('refunds when the money was already taken', async () => {
    const stripe = api(intent({ status: 'succeeded', amount_capturable: 0 }))

    const result = await settlePayment('pi_test_123', 'reject', stripe)

    expect(result.outcome).toBe('refunded')
    expect(stripe.refund).toHaveBeenCalledTimes(1)
    expect(stripe.cancel).not.toHaveBeenCalled()
  })

  it('reports an already-cancelled intent as released, not an error', async () => {
    const stripe = api(intent({ status: 'canceled', amount_capturable: 0 }))

    const result = await settlePayment('pi_test_123', 'reject', stripe)

    expect(result.outcome).toBe('released')
    expect(stripe.cancel).not.toHaveBeenCalled()
  })

  it('reports a missing intent as released, since nothing was charged', async () => {
    const stripe = api(null)

    const result = await settlePayment('pi_test_123', 'reject', stripe)

    expect(result.outcome).toBe('released')
    expect(stripe.refund).not.toHaveBeenCalled()
  })

  it('surfaces a Stripe failure instead of pretending the money moved', async () => {
    const stripe = api(intent())
    stripe.capture.mockRejectedValueOnce(new Error('Card declined'))

    await expect(settlePayment('pi_test_123', 'accept', stripe)).rejects.toThrow('Card declined')
  })
})
