import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

type Row = Record<string, unknown>
let rows: Row[] = []
let down = false
let perms: { email: string; role: string; permissions: string[]; isOwner: boolean } | null

vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from: (table: string) => {
      if (table !== 'loyalty_rates') throw new Error(`unexpected table: ${table}`)
      const failed = { data: null, error: { message: 'down' } }
      return {
        // No update or delete: the table only ever grows.
        insert: async (row: Row) => {
          if (down) return failed
          rows.push({ id: rows.length + 1, updated_at: '2026-12-23T15:00:00Z', ...row })
          return { data: null, error: null }
        },
        select: () => ({ order: () => ({ limit: async (n: number) => (down ? failed : { data: [...rows].reverse().slice(0, n), error: null }) }) }),
      }
    },
  },
}))
vi.mock('@/lib/get-user-permissions', async (orig) => ({
  ...(await orig<typeof import('@/lib/get-user-permissions')>()),
  getUserPermissions: async () => perms,
}))

import { GET, PUT } from './route'

const put = (body: unknown) =>
  PUT(new NextRequest('http://x/api/admin/loyalty/rates', { method: 'PUT', body: typeof body === 'string' ? body : JSON.stringify(body) }))
const as = (role: string, ...permissions: string[]) => { perms = { email: `${role}@x`, role, permissions, isOwner: role === 'owner' } }
const RATES = { points_per_pound_earned: 12, points_per_pound_spent: 150 }

beforeEach(() => {
  down = false
  rows = [{ id: 1, points_per_pound_earned: 10, points_per_pound_spent: 100, updated_at: '2026-12-01T00:00:00Z', updated_by: null }]
  as('manager', 'Loyalty')
})

describe('/api/admin/loyalty/rates permissions', () => {
  it.each(['owner', 'admin', 'manager'])('%s with loyalty access reads and saves', async (role) => {
    as(role, ...(role === 'owner' ? [] : ['Loyalty']))
    expect((await GET()).status).toBe(200)
    expect((await put(RATES)).status).toBe(200)
  })

  it('refuses signed-out visitors, customers, and staff without loyalty access', async () => {
    for (const set of [() => { perms = null }, () => as('staff', 'Kitchen'), () => as('manager', 'UserControl')]) {
      set()
      expect((await GET()).status).toBe(403)
      expect((await put(RATES)).status).toBe(403)
    }
    expect(rows).toHaveLength(1)
  })

  it('lets the promotions form read the rates, but not who changed them or save', async () => {
    as('staff', 'Promotions')
    expect(await (await GET()).json()).toEqual({ rates: { points_per_pound_earned: 10, points_per_pound_spent: 100 } })
    expect((await put(RATES)).status).toBe(403)
  })
})

describe('/api/admin/loyalty/rates saving', () => {
  it('keeps every change with who made it, whatever name the request gives', async () => {
    await put({ ...RATES, updated_by: 'someone@else' })
    as('admin', 'Loyalty')
    const body = await (await put({ ...RATES, points_per_pound_earned: 15 })).json()
    expect(body.rates).toEqual({ ...RATES, points_per_pound_earned: 15 })
    expect(body.history.map((h: Row) => [h.points_per_pound_earned, h.updated_by])).toEqual([[15, 'admin@x'], [12, 'manager@x'], [10, null]])
    expect((await (await GET()).json()).rates).toEqual(body.rates)
  })

  it.each([
    { ...RATES, points_per_pound_earned: 0 }, { ...RATES, points_per_pound_spent: -5 }, { ...RATES, points_per_pound_spent: '100' },
    { points_per_pound_earned: 10 }, null, 'not json',
  ])('refuses %j', async (body) => {
    expect((await put(body)).status).toBe(400)
    expect(rows).toHaveLength(1)
  })

  it('reports a database fault', async () => {
    down = true
    expect((await GET()).status).toBe(500)
    expect((await put(RATES)).status).toBe(500)
  })
})
