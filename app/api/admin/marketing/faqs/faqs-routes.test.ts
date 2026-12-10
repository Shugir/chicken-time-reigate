import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

type Perms = { email: string; role: 'owner' | 'staff'; permissions: string[]; isOwner: boolean } | null
let perms: Perms = null

vi.mock('@/lib/get-user-permissions', async (orig) => ({
  ...(await orig<typeof import('@/lib/get-user-permissions')>()),
  getUserPermissions: async () => perms,
}))

interface Row { id: string; question: string; answer: string; sort_order: number; is_published: boolean; created_at: number }
let rows: Row[] = []
let legacyFaq: Array<{ question: string; answer: string }> = []
let touched = 0
let seq = 0
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

/** Minimal in-memory stand-in for the supabase query builder calls these routes make. */
function faqTable() {
  touched += 1
  let filterId: string | null = null
  let op: 'select' | 'update' | 'delete' = 'select'
  let patch: Partial<Row> = {}
  const result = () => {
    if (op === 'select') return { data: [...rows].sort((a, b) => a.sort_order - b.sort_order || a.created_at - b.created_at), error: null }
    const hit = rows.filter((r) => r.id === filterId)
    if (op === 'update') hit.forEach((r) => Object.assign(r, patch))
    if (op === 'delete') rows = rows.filter((r) => r.id !== filterId)
    return { data: hit, error: null }
  }
  const q: Record<string, unknown> = {
    select: () => q,
    order: () => q,
    eq: (_c: string, v: string) => { filterId = v; return q },
    update: (p: Partial<Row>) => { op = 'update'; patch = p; return q },
    delete: () => { op = 'delete'; return q },
    insert: async (input: Partial<Row> | Partial<Row>[]) => {
      for (const r of Array.isArray(input) ? input : [input]) {
        seq += 1
        rows.push({ id: uuid(seq), is_published: true, sort_order: 0, created_at: seq, question: '', answer: '', ...r })
      }
      return { error: null }
    },
    then: (resolve: (v: unknown) => void) => resolve(result()),
  }
  return q
}

vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from: (table: string) => {
      if (table === 'marketing_faqs') return faqTable()
      touched += 1
      const q: Record<string, unknown> = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: { id: 1, faq: legacyFaq }, error: null }) }
      return q
    },
  },
}))

import { GET, POST } from './route'
import { PATCH, DELETE } from './[id]/route'
import { POST as REORDER } from './reorder/route'
import { POST as STARTER } from './starter/route'

const req = (body?: unknown) => new NextRequest('http://localhost/api/admin/marketing/faqs', {
  method: 'POST', body: body === undefined ? undefined : JSON.stringify(body), headers: { 'Content-Type': 'application/json' },
})
const ctx = (id: string) => ({ params: Promise.resolve({ id }) })
const marketing: Perms = { email: 'm@x', role: 'staff', permissions: ['Marketing'], isOwner: false }

beforeEach(() => {
  rows = []
  legacyFaq = []
  touched = 0
  seq = 0
  perms = marketing
})

describe('FAQ routes: auth', () => {
  const calls: Array<[string, () => Promise<Response>]> = [
    ['GET', () => GET()],
    ['POST', () => POST(req({ question: 'Q', answer: 'A' }))],
    ['PATCH', () => PATCH(req({ is_published: false }), ctx(uuid(1)))],
    ['DELETE', () => DELETE(req(), ctx(uuid(1)))],
    ['REORDER', () => REORDER(req({ ids: [] }))],
    ['STARTER', () => STARTER(req({}))],
  ]

  it.each(calls)('%s is 401 signed out and 403 without Marketing, reading nothing', async (_name, call) => {
    perms = null
    expect((await call()).status).toBe(401)
    perms = { email: 's@x', role: 'staff', permissions: ['StoreSettings', 'Kitchen'], isOwner: false }
    expect((await call()).status).toBe(403)
    expect(touched).toBe(0)
  })

  it('lets owners and Marketing staff in', async () => {
    expect((await GET()).status).toBe(200)
    perms = { email: 'o@x', role: 'owner', permissions: [], isOwner: true }
    expect((await GET()).status).toBe(200)
  })
})

describe('FAQ routes: CRUD', () => {
  it('creates, edits, unpublishes and deletes', async () => {
    const created = await POST(req({ question: ' Do you deliver? ', answer: 'Yes.' }))
    expect(created.status).toBe(201)
    const [faq] = await created.json()
    expect(faq).toMatchObject({ question: 'Do you deliver?', answer: 'Yes.', is_published: true, sort_order: 0 })

    const edited = await (await PATCH(req({ answer: 'Yes, across Reigate.', is_published: false }), ctx(faq.id))).json()
    expect(edited[0]).toMatchObject({ answer: 'Yes, across Reigate.', is_published: false })

    expect((await DELETE(req(), ctx(faq.id))).status).toBe(200)
    expect(rows).toEqual([])
  })

  it('appends new FAQs after the last position', async () => {
    await POST(req({ question: 'A?', answer: 'a' }))
    const list = await (await POST(req({ question: 'B?', answer: 'b' }))).json()
    expect(list.map((f: Row) => f.sort_order)).toEqual([0, 1])
  })

  it('rejects invalid input with 400 and unknown ids with 404', async () => {
    expect((await POST(req({ question: 'Q' }))).status).toBe(400)
    expect((await PATCH(req({ question: '' }), ctx(uuid(9)))).status).toBe(400)
    expect((await PATCH(req({ is_published: true }), ctx(uuid(9)))).status).toBe(404)
    expect((await DELETE(req(), ctx('not-a-uuid'))).status).toBe(404)
  })

  it('reorders when every id is named once, 409 otherwise', async () => {
    await POST(req({ question: 'A?', answer: 'a' }))
    await POST(req({ question: 'B?', answer: 'b' }))
    const [a, b] = rows
    const list = await (await REORDER(req({ ids: [b.id, a.id] }))).json()
    expect(list.map((f: Row) => f.question)).toEqual(['B?', 'A?'])
    expect((await REORDER(req({ ids: [a.id] }))).status).toBe(409)
  })
})

describe('FAQ routes: starter and legacy import', () => {
  it('adds 5 unpublished starter drafts once, never duplicating', async () => {
    const first = await (await STARTER(req({}))).json()
    expect(first.added).toBe(5)
    expect(first.faqs.every((f: Row) => !f.is_published)).toBe(true)
    const again = await (await STARTER(req({ source: 'starter' }))).json()
    expect(again.added).toBe(0)
    expect(rows).toHaveLength(5)
  })

  it('keeps an edited existing FAQ untouched', async () => {
    await POST(req({ question: 'What are your opening hours?', answer: 'My own answer.' }))
    await STARTER(req({}))
    expect(rows.filter((r) => r.question === 'What are your opening hours?')).toHaveLength(1)
    expect(rows.find((r) => r.question === 'What are your opening hours?')!.answer).toBe('My own answer.')
  })

  it('imports the older faq list as published rows', async () => {
    legacyFaq = [{ question: 'Old?', answer: 'Old.' }]
    const out = await (await STARTER(req({ source: 'legacy' }))).json()
    expect(out.added).toBe(1)
    expect(out.faqs[0]).toMatchObject({ question: 'Old?', is_published: true })
  })

  it('rejects an unknown source', async () => {
    expect((await STARTER(req({ source: 'web' }))).status).toBe(400)
  })
})
