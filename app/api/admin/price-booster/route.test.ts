import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

type Row = Record<string, unknown>
let boosters: Row[] = []
/** Hides enabled rows from the pre-check, as a concurrent enable would. */
let race = false
let perms: { email: string; role: string; permissions: string[]; isOwner: boolean } | null

const row = (mode: string, over: Row = {}): Row => ({
  mode, enabled: false, adjustment_type: 'percent', amount: '0', include_options: false, include_deals: false,
  days: [], categories: [], products: [], per_product: false, ...over,
})

/** In-memory price_boosters with the real unique "one enabled" rule. */
function query(table: string) {
  let rows = table === 'price_boosters' ? boosters : []
  let patch: Row | null = null
  const run = () => {
    if (!patch) return { data: rows, error: null }
    const others = boosters.filter((b) => !rows.includes(b))
    if (patch.enabled && others.some((b) => b.enabled)) return { data: null, error: { code: '23505', message: 'duplicate key' } }
    rows.forEach((r) => Object.assign(r, patch))
    return { data: rows, error: null }
  }
  const q = {
    select: () => q,
    order: () => q,
    eq: (c: string, v: unknown) => { rows = race && c === 'enabled' ? [] : rows.filter((r) => r[c] === v); return q },
    neq: (c: string, v: unknown) => { rows = rows.filter((r) => r[c] !== v); return q },
    update: (p: Row) => { patch = p; return q },
    maybeSingle: async () => { const r = run(); return { data: Array.isArray(r.data) ? r.data[0] ?? null : null, error: r.error } },
    then: (resolve: (v: unknown) => unknown) => Promise.resolve(run()).then(resolve),
  }
  return q
}

vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => query(t) } }))
vi.mock('@/lib/get-user-permissions', async (orig) => ({
  ...(await orig<typeof import('@/lib/get-user-permissions')>()),
  getUserPermissions: async () => perms,
}))

import { GET, PUT } from './route'

const put = (body: unknown) =>
  PUT(new NextRequest('http://x/api/admin/price-booster', { method: 'PUT', body: JSON.stringify(body) }))

beforeEach(() => {
  race = false
  boosters = [row('all'), row('days'), row('category'), row('products')]
  perms = { email: 'm@x', role: 'staff', permissions: ['PriceBooster'], isOwner: false }
})

describe('/api/admin/price-booster', () => {
  it('is admin/manager only: no PriceBooster permission → 403', async () => {
    perms = { email: 's@x', role: 'staff', permissions: ['Kitchen'], isOwner: false }
    expect((await GET()).status).toBe(403)
    expect((await put({ mode: 'all', enabled: false, adjustment_type: 'percent', amount: 1 })).status).toBe(403)
    perms = null
    expect((await GET()).status).toBe(403)
  })

  it('enables a mode', async () => {
    const res = await put({ mode: 'all', enabled: true, adjustment_type: 'percent', amount: 10 })
    expect(res.status).toBe(200)
    expect(boosters[0]).toMatchObject({ enabled: true, amount: 10, updated_by: 'm@x' })
  })

  it('refuses a second mode while one is on (mutual exclusivity)', async () => {
    boosters[1].enabled = true
    boosters[1].days = [5]
    const res = await put({ mode: 'all', enabled: true, adjustment_type: 'percent', amount: 10 })
    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({ error: "Turn off 'By Days' Price Booster first to use this mode.", active: 'days' })
    expect(boosters[0].enabled).toBe(false)
  })

  it('still lets the locked modes save settings while switched off', async () => {
    boosters[1].enabled = true
    expect((await put({ mode: 'all', enabled: false, adjustment_type: 'fixed', amount: 0.5 })).status).toBe(200)
  })

  it('the database index is the backstop when two enable at once', async () => {
    boosters[2].enabled = true
    race = true
    const res = await put({ mode: 'all', enabled: true, adjustment_type: 'percent', amount: 5 })
    expect(res.status).toBe(409)
  })

  it('rejects a typo-sized boost and an unknown mode', async () => {
    expect((await put({ mode: 'all', enabled: true, adjustment_type: 'percent', amount: 500 })).status).toBe(400)
    expect((await put({ mode: 'weekly', enabled: false, adjustment_type: 'percent', amount: 1 })).status).toBe(400)
  })
})
