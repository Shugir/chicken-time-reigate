import { beforeEach, describe, expect, it, vi } from 'vitest'

// What is owed, and that no refund is charged twice, is tested in supabase/tests/refund_points.sql.
let rpcError: { message: string } | null
const rpc = vi.fn(async () => ({ data: 200, error: rpcError }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { rpc: (...a: unknown[]) => rpc(...(a as [])) } }))

import { takeBackPoints } from './award'

beforeEach(() => {
  rpcError = null
  rpc.mockClear()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('takeBackPoints', () => {
  it('has the database take the points in one step', async () => {
    expect(await takeBackPoints('o1', 'r1')).toBe(true)
    expect(rpc.mock.calls).toEqual([['take_back_refund_points', { p_order_id: 'o1', p_refund_id: 'r1' }]])
  })

  it('says so, without throwing, when it did not finish', async () => {
    rpcError = { message: 'db down' }
    expect(await takeBackPoints('o1', 'r1')).toBe(false)
  })
})
