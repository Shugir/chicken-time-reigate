import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { STARTER_PRESETS } from '@/lib/reports/builder'

type Row = Record<string, unknown>
let perms: { email: string; role: string; permissions: string[]; isOwner: boolean } | null
let table: Row[]
const UUID = '11111111-1111-4111-8111-111111111111'

/** A tiny in-memory saved_report_templates table with the PostgREST calls the routes use. */
function query() {
  let rows = [...table]
  let op: { kind: 'insert' | 'update' | 'delete'; patch?: Row } | null = null
  const run = () => {
    if (op?.kind === 'insert') { const r = { id: UUID, ...op.patch }; table.push(r); return [r] }
    if (op?.kind === 'update') { for (const r of rows) Object.assign(r, op.patch); return rows }
    if (op?.kind === 'delete') { table = table.filter((t) => !rows.includes(t)); return rows }
    return rows
  }
  const q = {
    select: () => q, order: () => q, limit: () => q,
    eq: (c: string, v: unknown) => { rows = rows.filter((r) => r[c] === v); return q },
    insert: (p: Row) => { op = { kind: 'insert', patch: p }; return q },
    update: (p: Row) => { op = { kind: 'update', patch: p }; return q },
    delete: () => { op = { kind: 'delete' }; return q },
    single: async () => ({ data: run()[0], error: null }),
    maybeSingle: async () => ({ data: run()[0] ?? null, error: null }),
    then: (resolve: (v: unknown) => unknown) => Promise.resolve({ data: run(), error: null }).then(resolve),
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

const req = (method: string, body?: unknown) => new NextRequest('http://x/api/admin/reports/templates', { method, ...(body ? { body: JSON.stringify(body) } : {}) })
const ctx = (id = UUID) => ({ params: Promise.resolve({ id }) })
const valid = { name: 'Monthly Accountant Pack', description: 'For Sam', config: STARTER_PRESETS[0].config }

beforeEach(() => {
  perms = { email: 'manager@x', role: 'staff', permissions: ['Reports'], isOwner: false }
  table = []
})

describe('template routes are Reports-only', () => {
  it('401 signed out and 403 without Reports, for every method, with nothing written', async () => {
    for (const p of [null, { email: 'k@x', role: 'staff', permissions: ['Kitchen', 'Receipts'], isOwner: false }]) {
      perms = p
      const want = p ? 403 : 401
      expect((await GET()).status).toBe(want)
      expect((await POST(req('POST', valid))).status).toBe(want)
      expect((await PATCH(req('PATCH', valid), ctx())).status).toBe(want)
      expect((await DELETE(req('DELETE'), ctx())).status).toBe(want)
    }
    expect(table).toEqual([])
  })
})

describe('template CRUD', () => {
  it('creates with the author, lists, updates and deletes', async () => {
    const created = await POST(req('POST', valid))
    expect(created.status).toBe(201)
    expect(table[0]).toMatchObject({ name: 'Monthly Accountant Pack', description: 'For Sam', created_by: 'manager@x', config_json: STARTER_PRESETS[0].config })

    expect((await (await GET()).json()).templates).toHaveLength(1)

    const updated = await PATCH(req('PATCH', { ...valid, name: 'Quarterly pack', description: '' }), ctx())
    expect(updated.status).toBe(200)
    expect(table[0]).toMatchObject({ name: 'Quarterly pack', description: null })

    expect((await DELETE(req('DELETE'), ctx())).status).toBe(200)
    expect(table).toEqual([])
  })

  it('owners pass too', async () => {
    perms = { email: 'o@x', role: 'owner', permissions: [], isOwner: true }
    expect((await GET()).status).toBe(200)
  })

  it('400 for an invalid template; nothing stored', async () => {
    expect((await POST(req('POST', { ...valid, name: '' }))).status).toBe(400)
    expect((await POST(req('POST', { ...valid, config: { ...valid.config, blocks: [{ type: 'nope' }] } }))).status).toBe(400)
    expect((await POST(new NextRequest('http://x', { method: 'POST', body: 'not json' }))).status).toBe(400)
    expect(table).toEqual([])
  })

  it('404 for a bad or unknown id', async () => {
    expect((await PATCH(req('PATCH', valid), ctx('nope'))).status).toBe(404)
    expect((await DELETE(req('DELETE'), ctx('22222222-2222-4222-8222-222222222222'))).status).toBe(404)
  })
})
