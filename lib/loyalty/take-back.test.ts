import { beforeEach, describe, expect, it, vi } from 'vitest'

type Row = Record<string, unknown>
let order: Row
let refunds: Row[]
let ledger: Row[]
let balance: number
let rpcError: { message: string } | null
const rpc = vi.fn(async (_fn: string, a: { delta: number }) => {
  if (!rpcError) balance = Math.max(0, balance + a.delta)
  return { error: rpcError }
})

vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    rpc: (...a: unknown[]) => rpc(...(a as [string, { delta: number }])),
    from: (table: string) => {
      const filters: [string, unknown][] = []
      let deleting = false
      const tables: Record<string, Row[]> = { orders: [order], refunds, loyalty_transactions: ledger, profiles: [{ id: 'u1', loyalty_points: balance }] }
      const rows = () => tables[table]
        .filter((r) => filters.every(([c, v]) => r[c] === v))
      const q = {
        select: () => q,
        delete: () => { deleting = true; return q },
        eq: (c: string, v: unknown) => { filters.push([c, v]); return q },
        maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
        // The primary key refuses a second row with the same id.
        insert: async (row: Row) => {
          if (ledger.some((r) => r.id === row.id)) return { error: { code: '23505', message: 'duplicate key' } }
          ledger.push(row)
          return { error: null }
        },
        then: (resolve: (v: unknown) => unknown) => {
          const data = rows()
          if (deleting) ledger = ledger.filter((r) => !data.includes(r))
          return Promise.resolve({ data, error: null }).then(resolve)
        },
      }
      return q
    },
  },
}))

import { takeBackPoints } from './award'

const refund = (id: string, amount_pence: number, refund_type = 'custom') => {
  refunds.push({ id, order_id: 'o1', amount_pence, refund_type, status: 'succeeded' })
  return takeBackPoints('o1', id)
}
const debits = () => ledger.filter((r) => r.type === 'admin_debit').map((r) => r.points)

beforeEach(() => {
  // £20 of food and £3 delivery, which earned 200 points.
  order = { id: 'o1', total_amount: 23, delivery_fee: 3 }
  refunds = []
  ledger = [{ id: 'e1', user_id: 'u1', order_id: 'o1', points: 200, type: 'earn' }]
  balance = 1000
  rpcError = null
  rpc.mockClear()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('takeBackPoints', () => {
  it('takes every point back on a full refund, and tells the customer why', async () => {
    await refund('r1', 2300, 'full')
    expect(balance).toBe(800)
    expect(ledger[1]).toEqual({ id: 'r1', user_id: 'u1', order_id: 'o1', points: -200, type: 'admin_debit', note: 'Order refunded' })
  })

  it('takes a share on a part refund, and no more than were earned in all', async () => {
    await refund('r1', 500, 'items')
    expect(debits()).toEqual([-50])
    await refund('r2', 1800, 'full')
    expect(debits()).toEqual([-50, -150])
    expect(balance).toBe(800)
  })

  it('takes nothing for a delivery refund: the fee earned no points', async () => {
    await refund('r1', 300, 'delivery')
    expect(debits()).toEqual([])
    await refund('r2', 2000, 'full')
    expect(debits()).toEqual([-200])
  })

  it('takes them once when the same refund is handled twice', async () => {
    await refund('r1', 1000)
    await takeBackPoints('o1', 'r1')
    refunds.push({ id: 'r2', order_id: 'o1', amount_pence: 500, refund_type: 'custom', status: 'pending' })
    await takeBackPoints('o1', 'r1')
    expect(balance).toBe(900)
  })

  it('does not double up when two calls for one refund overlap', async () => {
    refunds.push({ id: 'r1', order_id: 'o1', amount_pence: 2300, refund_type: 'full', status: 'succeeded' })
    await Promise.all([takeBackPoints('o1', 'r1'), takeBackPoints('o1', 'r1')])
    expect(balance).toBe(800)
  })

  it('takes only what is left when the points were already spent', async () => {
    balance = 60
    await refund('r1', 2300, 'full')
    expect(balance).toBe(0)
    expect(debits()).toEqual([-60])
  })

  it('does nothing for an order that earned no points', async () => {
    ledger = []
    await refund('r1', 2300, 'full')
    expect(rpc).not.toHaveBeenCalled()
    expect(ledger).toEqual([])
  })

  it('leaves no ledger row when the balance could not be changed', async () => {
    rpcError = { message: 'db down' }
    await refund('r1', 2300, 'full')
    expect(debits()).toEqual([])
  })
})
