import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

type Row = Record<string, unknown>
let perms: { email: string; role: string; permissions: string[]; isOwner: boolean } | null
let table: Row[]
let calls: { method: string; args: unknown[] }[]
let dbError: { message: string } | null

/** A tiny in-memory expenses table with the PostgREST calls the routes use. */
function query() {
  let rows = [...table]
  let op: { kind: 'insert' | 'update' | 'delete'; patch?: Row } | null = null
  const rec = (m: string, f: (r: Row, a: unknown[]) => boolean) => (...a: unknown[]) => { calls.push({ method: m, args: a }); rows = rows.filter((r) => f(r, a)); return q }
  const run = () => {
    if (op?.kind === 'insert') { const r = { id: `e${table.length + 1}`, ...op.patch }; table.push(r); return [r] }
    if (op?.kind === 'update') { for (const r of rows) Object.assign(table.find((t) => t.id === r.id)!, op.patch); return rows.map((r) => table.find((t) => t.id === r.id)!) }
    if (op?.kind === 'delete') { table = table.filter((t) => !rows.includes(t)); return rows }
    return rows
  }
  const q = {
    select: () => q, order: () => q, limit: (n: number) => { rows = rows.slice(0, n); return q },
    eq: rec('eq', (r, [c, v]) => r[c as string] === v),
    gte: rec('gte', (r, [c, v]) => (r[c as string] as string) >= (v as string)),
    lte: rec('lte', (r, [c, v]) => (r[c as string] as string) <= (v as string)),
    insert: (p: Row) => { op = { kind: 'insert', patch: p }; return q },
    update: (p: Row) => { op = { kind: 'update', patch: p }; return q },
    delete: () => { op = { kind: 'delete' }; return q },
    single: async () => (dbError ? { data: null, error: dbError } : { data: run()[0], error: null }),
    maybeSingle: async () => (dbError ? { data: null, error: dbError } : { data: run()[0] ?? null, error: null }),
    then: (resolve: (v: unknown) => unknown) => Promise.resolve(dbError ? { data: null, error: dbError } : { data: run(), error: null }).then(resolve),
  }
  return q
}

vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: () => query() } }))
vi.mock('@/lib/get-user-permissions', async (orig) => ({
  ...(await orig<typeof import('@/lib/get-user-permissions')>()),
  getUserPermissions: async () => perms,
}))

import { GET, POST } from './route'
import { PATCH, DELETE } from './[id]/route'

const ID = '11111111-2222-3333-4444-555555555555'
const body = {
  expense_date: '2026-12-03', category: 'packaging', description: 'Boxes', supplier: 'Bunzl',
  amount_pence: 6000, vat_reclaimable: true, vat_pence: 1000, payment_method: 'bank_transfer', reference: 'B-1', notes: null,
}
const manager = { email: 'manager@x', role: 'staff', permissions: ['Reports'], isOwner: false }
const get = (qs = '') => GET(new NextRequest(`http://x/api/admin/expenses${qs}`))
const post = (b: unknown) => POST(new NextRequest('http://x/api/admin/expenses', { method: 'POST', body: JSON.stringify(b) }))
const ctx = (id = ID) => ({ params: Promise.resolve({ id }) })
const patch = (b: unknown, id = ID) => PATCH(new NextRequest(`http://x/api/admin/expenses/${id}`, { method: 'PATCH', body: JSON.stringify(b) }), ctx(id))
const del = (id = ID) => DELETE(new NextRequest(`http://x/api/admin/expenses/${id}`, { method: 'DELETE' }), ctx(id))

beforeEach(() => {
  perms = manager
  calls = []
  dbError = null
  table = [
    { id: ID, ...body, expense_date: '2026-12-01', category: 'food_stock', payment_method: 'card' },
    { id: 'old', ...body, expense_date: '2026-10-01' },
  ]
})

describe('permissions', () => {
  const routes = [
    ['GET', () => get()], ['POST', () => post(body)], ['PATCH', () => patch(body)], ['DELETE', () => del()],
  ] as const
  for (const [name, call] of routes) {
    it(`${name}: 401 signed out, 403 without Reports, nothing touched`, async () => {
      const before = JSON.stringify(table)
      perms = null
      expect((await call()).status).toBe(401)
      perms = { ...manager, permissions: ['Refunds', 'Receipts', 'Dashboard'] }
      expect((await call()).status).toBe(403)
      expect(JSON.stringify(table)).toBe(before)
    })
  }
  it('owners pass without the Reports tick', async () => {
    perms = { email: 'o@x', role: 'owner', permissions: [], isOwner: true }
    expect((await get()).status).toBe(200)
  })
})

describe('GET', () => {
  it('filters by date range, category and payment method', async () => {
    const res = await get('?from=2026-12-01&to=2026-12-31&category=food_stock&payment_method=card')
    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json.expenses.map((e: Row) => e.id)).toEqual([ID])
    expect(json.truncated).toBe(false)
    expect(calls).toEqual(expect.arrayContaining([
      { method: 'gte', args: ['expense_date', '2026-12-01'] },
      { method: 'lte', args: ['expense_date', '2026-12-31'] },
      { method: 'eq', args: ['category', 'food_stock'] },
      { method: 'eq', args: ['payment_method', 'card'] },
    ]))
  })
  it('400 on bad filters', async () => {
    expect((await get('?from=2026-13-01')).status).toBe(400)
    expect((await get('?category=beer')).status).toBe(400)
    expect((await get('?payment_method=cheque')).status).toBe(400)
  })
})

describe('POST', () => {
  it('creates an expense in pence and records who added it', async () => {
    const res = await post(body)
    expect(res.status).toBe(201)
    const { expense } = await res.json()
    expect(expense).toMatchObject({ amount_pence: 6000, vat_pence: 1000, created_by: 'manager@x' })
    expect(table).toHaveLength(3)
  })
  it('400 on invalid pence/VAT, nothing inserted', async () => {
    for (const bad of [{ amount_pence: 0 }, { amount_pence: 10.5 }, { vat_pence: 7000 }, { vat_reclaimable: false, vat_pence: 5 }]) {
      const res = await post({ ...body, ...bad })
      expect(res.status).toBe(400)
    }
    expect(table).toHaveLength(2)
  })
  it('ignores a client-supplied created_by', async () => {
    const { expense } = await (await post({ ...body, created_by: 'someone-else' })).json()
    expect(expense.created_by).toBe('manager@x')
  })
  it('500 with the database message on failure', async () => {
    dbError = { message: 'db down' }
    const res = await post(body)
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'db down' })
  })
})

describe('PATCH / DELETE', () => {
  it('updates every editable field', async () => {
    const res = await patch({ ...body, description: 'Bigger boxes', amount_pence: 9000, vat_pence: 1500 })
    expect(res.status).toBe(200)
    expect(table.find((t) => t.id === ID)).toMatchObject({ description: 'Bigger boxes', amount_pence: 9000, vat_pence: 1500 })
  })
  it('400 on invalid body, 404 on unknown or malformed id', async () => {
    expect((await patch({ ...body, amount_pence: -1 })).status).toBe(400)
    expect((await patch(body, '99999999-2222-3333-4444-555555555555')).status).toBe(404)
    expect((await patch(body, 'not-a-uuid')).status).toBe(404)
  })
  it('deletes one expense; 404 when it is already gone', async () => {
    expect((await del()).status).toBe(200)
    expect(table.map((t) => t.id)).toEqual(['old'])
    expect((await del()).status).toBe(404)
  })
})
