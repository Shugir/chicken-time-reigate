import { expect, it, vi } from 'vitest'

vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: {} }))

import { refundedSince } from './failed'

it('adds up only what reached the customer after the refund that failed', () => {
  const at = (day: number) => `2026-12-${day}T10:00:00Z`
  expect(refundedSince({
    id: 'r1', amount_pence: 1000, created_at: at(20),
    orders: { refunds: [
      { amount_pence: 1000, status: 'failed', created_at: at(20) },
      { amount_pence: 1, status: 'succeeded', created_at: at(19) },
      { amount_pence: 400, status: 'succeeded', created_at: at(21) },
      { amount_pence: 600, status: 'succeeded', created_at: at(22) },
      { amount_pence: 5000, status: 'failed', created_at: at(23) },
      { amount_pence: 5000, status: 'pending', created_at: at(24) },
    ] },
  })).toBe(1000)
  expect(refundedSince({ id: 'r1', amount_pence: 1, created_at: at(20), orders: null })).toBe(0)
})
