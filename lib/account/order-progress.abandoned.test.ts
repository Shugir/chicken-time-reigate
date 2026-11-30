import { describe, it, expect } from 'vitest'
import { statusLabel } from './order-progress'

describe('statusLabel for an abandoned checkout', () => {
  it('calls a never-paid checkout "Abandoned" rather than "Pending"', () => {
    // `pending` means the Stripe session never completed, so the card was never
    // authorised. Showing "Pending" implies the shop has it, which is what left four
    // stale rows sitting in the customer's Active Orders.
    expect(statusLabel({ status: 'pending', delivery_status: null })).toBe('Abandoned')
  })

  it('still shows a paid-but-unaccepted order as awaiting acceptance', () => {
    expect(statusLabel({ status: 'pending_approval', delivery_status: null })).toBe('Awaiting acceptance')
  })
})
