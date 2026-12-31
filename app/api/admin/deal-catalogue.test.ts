import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * Route-level tests for the deal catalogue APIs.
 *
 * The session layer is stubbed rather than driven through cookies: these tests
 * exercise the handlers' own validation, cascade and delete-guard logic, which is
 * what Phase 2 added. Permission wiring itself is covered by the existing
 * "Forbidden" branches and is unchanged from the other admin routes.
 */

const perms = { email: 'test@local', role: 'owner' as const, permissions: ['Deals'], isOwner: true }

vi.mock('@/lib/get-user-permissions', () => ({
  getUserPermissions: vi.fn(async () => perms),
  hasPermission: vi.fn(() => true),
}))

const { refreshHomepage } = vi.hoisted(() => ({ refreshHomepage: vi.fn() }))
vi.mock('@/lib/homepage/server', () => ({ refreshHomepage }))

/** A tiny in-memory stand-in for the bits of the supabase client these routes use. */
type Row = Record<string, unknown>
const tables: Record<string, Row[]> = { deal_sections: [], deal_categories: [], deals: [] }
let seq = 0
const nextId = () => `id-${++seq}`

vi.mock('@/lib/supabase-admin', () => {
  const query = (table: string) => {
    const filters: ((r: Row) => boolean)[] = []
    let mode: 'select' | 'insert' | 'update' | 'delete' = 'select'
    let payload: Row = {}
    let returning = false
    let countHead = false
    // Returning only the requested columns is how the real client behaves; without
    // it a route that forgets a column in its select() still looks correct here.
    let columns: string[] | null = null

    const project = (row: Row): Row => {
      if (!columns) return row
      const out: Row = {}
      for (const c of columns) out[c] = row[c] ?? null
      return out
    }

    const run = () => {
      const rows = tables[table]
      if (mode === 'insert') {
        const row = { id: nextId(), created_at: 'now', ...payload }
        rows.push(row)
        return { data: returning ? project(row) : null, error: null }
      }
      const matches = rows.filter((r) => filters.every((f) => f(r)))

      if (mode === 'update') {
        matches.forEach((r) => Object.assign(r, payload))
        return { data: returning ? matches.map(project) : null, error: null }
      }
      if (mode === 'delete') {
        matches.forEach((r) => { rows.splice(rows.indexOf(r), 1) })
        return { data: null, error: null }
      }
      // A (section_id, slug) collision has to behave like the real unique index.
      if (countHead) return { count: matches.length, error: null }
      return { data: matches.map(project), error: null }
    }

    const api: Record<string, unknown> = {
      select: (cols?: string, opts?: { count?: string; head?: boolean }) => {
        returning = mode === 'insert' || mode === 'update'
        if (opts?.head) countHead = true
        if (cols && cols.trim() !== '*') columns = cols.split(',').map((c) => c.trim())
        return api
      },
      insert: (r: Row) => { mode = 'insert'; payload = r; return api },
      update: (r: Row) => { mode = 'update'; payload = r; return api },
      delete: () => { mode = 'delete'; return api },
      eq: (k: string, v: unknown) => { filters.push((r) => r[k] === v); return api },
      order: () => api,
      limit: () => api,
      maybeSingle: () => {
        const r = run()
        const row = Array.isArray(r.data) ? r.data[0] ?? null : (r.data ?? null)
        return { data: row, error: null }
      },
      single: () => {
        const r = run()
        const row = Array.isArray(r.data) ? r.data[0] : r.data
        return { data: row ?? null, error: null }
      },
      then: (res: (v: unknown) => unknown) => res(run()),
    }
    return api
  }
  return { supabaseAdmin: { from: (t: string) => query(t) } }
})

import { POST as createSection } from '@/app/api/admin/deal-sections/route'
import { PATCH as patchSection, DELETE as deleteSection } from '@/app/api/admin/deal-sections/[id]/route'
import { POST as createCategory } from '@/app/api/admin/deal-categories/route'
import { PATCH as patchCategory } from '@/app/api/admin/deal-categories/[id]/route'
import { POST as createDeal } from '@/app/api/admin/deals/route'
import { GET as getDeal } from '@/app/api/admin/deals/[id]/route'

const json = (body: unknown) =>
  new Request('http://localhost/api/x', { method: 'POST', body: JSON.stringify(body) }) as never

const jsonUrl = (url: string, body: unknown) =>
  new Request(url, { method: 'PATCH', body: JSON.stringify(body) }) as never

const params = (id: string) => ({ params: Promise.resolve({ id }) })

beforeEach(() => {
  tables.deal_sections = []
  tables.deal_categories = []
  tables.deals = []
})

describe('deal sections API', () => {
  it('rejects a section with no image', async () => {
    const res = await createSection(json({ name: 'Sections', slug: 'sections' }))
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatch(/image/i)
  })

  it('rejects a malformed slug', async () => {
    const res = await createSection(json({ name: 'S', slug: 'Not A Slug', image_url: '/x.jpg' }))
    expect(res.status).toBe(400)
  })

  it('creates a section with an image', async () => {
    const res = await createSection(json({ name: 'Peri-Peri', slug: 'peri-peri', image_url: '/x.jpg' }))
    expect(res.status).toBe(201)
    const body = await res.json()
    expect(body.name).toBe('Peri-Peri')
    expect(body.image_url).toBe('/x.jpg')
  })

  it('derives a slug when none is supplied, since the column is NOT NULL', async () => {
    const res = await createSection(json({ name: 'Meals For Sharing!', image_url: '/x.jpg' }))
    expect(res.status).toBe(201)
    expect((await res.json()).slug).toBe('meals-for-sharing')
  })

  it('refuses to delete a section with children until a cascade is confirmed', async () => {
    const res = await createSection(json({ name: 'A', slug: 'a', image_url: '/x.jpg' }))
    const section = await res.json()
    tables.deal_categories.push({ id: 'c1', section_id: section.id, slug: 'c1' })
    tables.deals.push({ id: 'd1', section_id: section.id, slug: 'd1' })

    const blocked = await deleteSection(
      { nextUrl: new URL('http://localhost/api/x') } as never,
      params(section.id),
    )
    expect(blocked.status).toBe(409)
    const body = await blocked.json()
    expect(body.categories).toBe(1)
    expect(body.deals).toBe(1)
    expect(body.cascadable).toBe(true)
  })

  it('toggles visibility', async () => {
    const res = await createSection(json({ name: 'A', slug: 'a', image_url: '/x.jpg' }))
    const section = await res.json()
    refreshHomepage.mockClear()
    const patched = await patchSection(jsonUrl('http://localhost/api/x', { is_active: false }) as never, params(section.id))
    expect(patched.status).toBe(200)
    expect((await patched.json()).is_active).toBe(false)
    // The homepage deals follow at once.
    expect(refreshHomepage).toHaveBeenCalledTimes(1)
  })
})

describe('deal categories API', () => {
  it('requires a section', async () => {
    const res = await createCategory(json({ name: 'Cat', slug: 'cat', image_url: '/x.jpg' }))
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatch(/section_id/)
  })

  it('requires an image', async () => {
    tables.deal_sections.push({ id: 's1', slug: 'a' })
    const res = await createCategory(json({ section_id: 's1', name: 'Cat', slug: 'cat' }))
    expect(res.status).toBe(400)
  })

  it('rejects a category move to an unknown section', async () => {
    tables.deal_categories.push({ id: 'c1', section_id: 's1', slug: 'c' })
    const res = await patchCategory(jsonUrl('http://localhost/api/x', { section_id: 'nope' }) as never, params('c1'))
    expect(res.status).toBe(404)
  })
})

describe('deals API - catalogue rules and price sync', () => {
  beforeEach(() => {
    tables.deal_sections.push({ id: 's1', slug: 'a' })
    tables.deal_categories.push({ id: 'c1', section_id: 's1', slug: 'c' })
  })

  it('rejects a bundle with no category', async () => {
    const res = await createDeal(json({
      type: 'bundle', name: 'B', config: { groups: [{ label: 'Main', min_qty: 1, max_qty: 1, item_ids: ['a'] }], price: 5 }, image_url: '/x.jpg',
    }))
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatch(/category/i)
  })

  it('rejects a bundle with no image', async () => {
    const res = await createDeal(json({
      type: 'bundle', name: 'B', config: { groups: [{ label: 'Main', min_qty: 1, max_qty: 1, item_ids: ['a'] }], price: 5 }, category_id: 'c1',
    }))
    expect(res.status).toBe(400)
  })

  it('rejects a bundle whose category belongs to another section', async () => {
    tables.deal_sections.push({ id: 's2', slug: 'b' })
    const res = await createDeal(json({
      type: 'bundle', name: 'B', config: { groups: [{ label: 'Main', min_qty: 1, max_qty: 1, item_ids: ['a'] }], price: 5 }, category_id: 'c1', section_id: 's2', image_url: '/x.jpg',
    }))
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatch(/section/i)
  })

  it('mirrors config.price into the catalogue price', async () => {
    const res = await createDeal(json({
      type: 'bundle', name: 'B', config: { groups: [{ label: 'Main', min_qty: 1, max_qty: 1, item_ids: ['a'] }], price: 7.49 }, category_id: 'c1', image_url: '/x.jpg',
    }))
    expect(res.status).toBe(201)
    expect((await res.json()).price).toBe(7.49)
  })

  it('keeps bogo outside the catalogue and gives it no price', async () => {
    const res = await createDeal(json({
      type: 'bogo', name: 'Rule',
      config: { buy: { qty: 1, item_ids: ['a'] }, get: { qty: 1, item_ids: ['a'], discount: 'free' } },
    }))
    expect(res.status).toBe(201)
    const body = await res.json()
    expect(body.price).toBeNull()
    expect(body.category_id ?? null).toBeNull()
  })

  it('refuses to file a bogo rule inside a category', async () => {
    const res = await createDeal(json({
      type: 'bogo', name: 'Rule', category_id: 'c1',
      config: { buy: { qty: 1, item_ids: ['a'] }, get: { qty: 1, item_ids: ['a'], discount: 'free' } },
    }))
    expect(res.status).toBe(400)
  })
})

describe('GET a deal for the editor', () => {
  beforeEach(() => {
    tables.deal_sections.push({ id: 's1', slug: 'a' })
    tables.deal_categories.push({ id: 'c1', section_id: 's1', slug: 'c' })
  })

  it('returns the saved catalogue fields so Edit shows the right section and category', async () => {
    const created = await createDeal(json({
      type: 'bundle', name: 'Filed', config: { groups: [{ label: 'Main', min_qty: 1, max_qty: 1, item_ids: ['a'] }], price: 9.49 },
      category_id: 'c1', description: '5 x Strips\n1 x Drink', sort_order: 3, image_url: '/x.jpg',
    }))
    expect(created.status).toBe(201)
    const { id } = await created.json()

    const res = await getDeal(new Request('http://localhost/api/x') as never, params(id))
    expect(res.status).toBe(200)
    const body = await res.json()

    // These four were missing from the select, which made the editor open blank.
    expect(body.section_id).toBe('s1')
    expect(body.category_id).toBe('c1')
    expect(body.description).toBe('5 x Strips\n1 x Drink')
    expect(body.sort_order).toBe(3)
    // The rest of the editor's fields must survive too.
    expect(body.image_url).toBe('/x.jpg')
    expect(body.config.price).toBe(9.49)
  })

  it('returns null section and category for a rule, which is never filed', async () => {
    const created = await createDeal(json({
      type: 'bogo', name: 'Rule',
      config: { buy: { qty: 1, item_ids: ['a'] }, get: { qty: 1, item_ids: ['a'], discount: 'free' } },
    }))
    const { id } = await created.json()
    const body = await (await getDeal(new Request('http://localhost/api/x') as never, params(id))).json()
    expect(body.section_id).toBeNull()
    expect(body.category_id).toBeNull()
  })
})

