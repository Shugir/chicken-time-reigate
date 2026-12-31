import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

type Row = Record<string, unknown>
let profiles: Map<string, number>
let ledger: Row[]
let ledgerBroken: boolean
let permissions: string[]

vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    // As in the database: refuses to go below zero, and leaves the lifetime total alone.
    rpc: async (fn: string, a: { uid: string; cost: number }) => {
      if (fn !== 'redeem_loyalty_points') throw new Error(`unexpected ${fn}`)
      const held = profiles.get(a.uid)
      if (held === undefined || held < a.cost) return { data: null, error: null }
      profiles.set(a.uid, held - a.cost)
      return { data: held - a.cost, error: null }
    },
    auth: { admin: { listUsers: async () => ({ data: { users: [{ id: 'u1', email: 'jane@x' }, { id: 'u2', email: 'bob@x' }] } }) } },
    from: (table: string) => table === 'profiles'
      ? {
          upsert: async (row: { id: string }) => {
            if (row.id === 'ghost') return { error: { code: '23503', message: 'no such user' } }
            if (!profiles.has(row.id)) profiles.set(row.id, 0)
            return { error: null }
          },
          select: () => ({
            eq: (_: string, id: string) => ({ maybeSingle: async () => ({ data: profiles.has(id) ? { loyalty_points: profiles.get(id) } : null, error: null }) }),
            order: async () => ({ data: [...profiles].map(([id, loyalty_points]) => ({ id, loyalty_points })).sort((a, b) => b.loyalty_points - a.loyalty_points), error: null }),
          }),
        }
      : { insert: async (row: Row) => { if (ledgerBroken) return { error: { message: 'down' } }; ledger.push(row); return { error: null } } },
  },
}))
vi.mock('@/lib/get-user-permissions', () => ({
  getUserPermissions: async () => ({ permissions }),
  hasPermission: (p: { permissions: string[] }, name: string) => p.permissions.includes(name),
}))

import { GET, POST } from '@/app/api/admin/loyalty/route'
import { POST as POST_USER } from '@/app/api/admin/users/[id]/points/route'

const loyalty = (body: Row) => POST(new NextRequest('http://x', { method: 'POST', body: JSON.stringify({ user_id: 'u1', ...body }) }))
const user = (body: Row, id = 'u1') => POST_USER(new NextRequest('http://x', { method: 'POST', body: JSON.stringify(body) }), { params: Promise.resolve({ id }) })

beforeEach(() => {
  profiles = new Map([['u1', 100]])
  ledger = []
  ledgerBroken = false
  permissions = ['Loyalty', 'UserControl']
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('points changed by staff', () => {
  it('move the balance the customer sees, from either screen, with a history entry each', async () => {
    expect(await (await loyalty({ points: 50, type: 'admin_credit' })).json()).toMatchObject({ balance: 150, applied: 50 })
    expect(await (await loyalty({ points: 30, type: 'admin_debit', note: ' Mistake ' })).json()).toMatchObject({ balance: 120, applied: -30 })
    expect(await (await user({ delta: 5 })).json()).toMatchObject({ balance: 125, applied: 5 })
    expect(await (await user({ delta: -25 })).json()).toMatchObject({ balance: 100, applied: -25 })
    expect(profiles.get('u1')).toBe(100)
    expect(ledger.map((r) => [r.user_id, r.points, r.type, r.note])).toEqual([
      ['u1', 50, 'admin_credit', 'Points added by New Chicken Time'],
      ['u1', -30, 'admin_debit', 'Mistake'],
      ['u1', 5, 'admin_credit', 'Points added by New Chicken Time'],
      ['u1', -25, 'admin_debit', 'Points removed by New Chicken Time'],
    ])
  })

  it('never take more than the customer has, and record what was really taken', async () => {
    expect(await (await loyalty({ points: 500, type: 'admin_debit' })).json()).toMatchObject({ balance: 0, applied: -100 })
    expect(ledger.map((r) => r.points)).toEqual([-100])
    expect((await loyalty({ points: 1, type: 'admin_debit' })).status).toBe(409)
    expect(ledger).toHaveLength(1)
  })

  it('reach a customer who has no points record yet, and refuse an unknown one', async () => {
    expect(await (await user({ delta: 40 }, 'u2')).json()).toMatchObject({ balance: 40 })
    expect((await user({ delta: 40 }, 'ghost')).status).toBe(500)
    expect(ledger).toHaveLength(1)
  })

  it('put the balance back when the history entry cannot be saved', async () => {
    ledgerBroken = true
    expect((await loyalty({ points: 50, type: 'admin_credit' })).status).toBe(500)
    expect((await loyalty({ points: 50, type: 'admin_debit' })).status).toBe(500)
    expect(profiles.get('u1')).toBe(100)
  })

  it('refuse anything but a whole number, and staff without the permission', async () => {
    for (const points of [0, 1.5, '50', null]) expect((await loyalty({ points, type: 'admin_credit' })).status).toBe(400)
    expect((await user({ delta: 2.5 })).status).toBe(400)
    permissions = []
    expect([(await loyalty({ points: 5, type: 'admin_credit' })).status, (await user({ delta: 5 })).status]).toEqual([403, 403])
    expect([profiles.get('u1'), ledger.length]).toEqual([100, 0])
  })
})

it('the admin list shows the balance the customer sees, not a sum of the history', async () => {
  profiles.set('u2', 700)
  ledger.push({ user_id: 'u1', points: 9999 })
  const list = await (await GET(new NextRequest('http://x'))).json()
  expect(list).toEqual([{ user_id: 'u2', email: 'bob@x', balance: 700 }, { user_id: 'u1', email: 'jane@x', balance: 100 }])
})
