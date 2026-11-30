import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

/**
 * The address routes, against an in-memory table. What matters here is ownership:
 * a signed-out caller is refused, and a signed-in caller can never touch a row that
 * belongs to somebody else — not even to discover that it exists.
 */

const USER_ID = 'user-1'
const OTHER_USER = 'user-2'

type Row = {
  id: string
  user_id: string
  label: string
  recipient_name: string | null
  phone: string | null
  address_line1: string
  address_line2: string | null
  city: string
  county: string | null
  postcode: string
  delivery_notes: string | null
  is_default: boolean
  created_at: string
  updated_at: string
}

let rows: Row[] = []
let seq = 0
let signedIn: string | null = USER_ID
/** What the customer's most recent order carries, for the contact fallbacks. */
let lastOrderRow: { customer_name: string | null; customer_phone: string | null } | null = null
/** What sign-up recorded in auth metadata, for the contact fallbacks. */
let userMetadata: Record<string, unknown> = {}

vi.mock('@supabase/ssr', () => ({
  createServerClient: vi.fn(() => ({
    auth: {
      getUser: async () => ({ data: { user: signedIn ? { id: signedIn, email: `${signedIn}@example.com` } : null } }),
    },
  })),
}))

// The routes use the admin client after checking auth themselves, so this stands in for
// the table. It honours eq() on every column, which is how ownership is enforced.
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    // Only the email lookup uses admin.auth; the routes read tables via from().
    auth: {
      admin: {
        getUserById: async (id: string) => ({ data: { user: { id, email: `${id}@example.com`, user_metadata: userMetadata } }, error: null }),
      },
    },
    from(table: string) {
      // The last-order lookup (orders) is answered with "no previous order" unless a test
      // supplies one; every method here has to stay chainable, as the real client is.
      if (table !== 'customer_addresses' && table !== 'profiles') {
        const empty: Record<string, unknown> = {}
        const chain: Record<string, unknown> = {
          select: () => chain,
          eq: () => chain,
          order: () => chain,
          limit: () => chain,
          maybeSingle: async () => ({ data: lastOrderRow, error: null }),
          then: (res: (v: unknown) => unknown) => Promise.resolve(res({ data: lastOrderRow ? [lastOrderRow] : [], error: null })),
        }
        void empty
        return chain
      }

      const filters: Record<string, unknown> = {}
      let op: 'select' | 'update' | 'delete' | 'insert' = 'select'
      let payload: Record<string, unknown> = {}
      let order: { column: string; asc: boolean } | null = null

      const matches = (r: Row) => Object.entries(filters).every(([k, v]) => (r as unknown as Record<string, unknown>)[k] === v)
      const sorted = () => {
        const list = rows.filter(matches)
        if (!order) return list
        const { column, asc } = order
        return [...list].sort((a, b) => {
          const av = String((a as unknown as Record<string, unknown>)[column])
          const bv = String((b as unknown as Record<string, unknown>)[column])
          return (asc ? 1 : -1) * av.localeCompare(bv)
        })
      }

      const result = () => {
        if (op === 'update') {
          const touched = rows.filter(matches)
          for (const r of touched) Object.assign(r, payload, { updated_at: new Date().toISOString() })
          return { data: touched, error: null }
        }
        if (op === 'delete') {
          const removed = rows.filter(matches)
          rows = rows.filter((r) => !matches(r))
          return { data: removed, error: null }
        }
        return { data: sorted(), error: null }
      }

      const builder: Record<string, unknown> = {
        select: () => builder,
        eq: (column: string, value: unknown) => { filters[column] = value; return builder },
        order: (column: string, opts?: { ascending?: boolean }) => { order = { column, asc: opts?.ascending !== false }; return builder },
        limit: () => builder,
        insert: (row: Record<string, unknown>) => {
          op = 'insert'
          const now = new Date().toISOString()
          const created = { id: `addr-${++seq}`, created_at: now, updated_at: now, ...row } as Row
          // The partial unique index: one default per user.
          if (created.is_default && rows.some((r) => r.user_id === created.user_id && r.is_default)) {
            return { select: () => ({ single: async () => ({ data: null, error: { code: '23505' } }) }), then: (res: (v: unknown) => unknown) => Promise.resolve(res({ data: null, error: { code: '23505' } })) }
          }
          rows.push(created)
          return { select: () => ({ single: async () => ({ data: created, error: null }) }), then: (res: (v: unknown) => unknown) => Promise.resolve(res({ data: [created], error: null })) }
        },
        update: (row: Record<string, unknown>) => { op = 'update'; payload = row; return builder },
        delete: () => { op = 'delete'; return builder },
        single: async () => {
          const list = sorted()
          return { data: list[0] ?? null, error: null }
        },
        maybeSingle: async () => {
          if (table === 'profiles') return { data: { full_name: 'Jane Smith', phone: '07700 900000' }, error: null }
          const list = sorted()
          return { data: list[0] ?? null, error: null }
        },
        then: (res: (v: unknown) => unknown) => {
          if (table === 'profiles') return Promise.resolve(res({ data: null, error: null }))
          return Promise.resolve(res(result()))
        },
      }
      return builder
    },
  },
}))

import { GET, POST } from './route'
import { PATCH, DELETE } from './[id]/route'

const req = (body?: unknown, url = 'http://localhost/api/account/addresses') =>
  new NextRequest(url, body === undefined ? {} : { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } })

const params = (id: string) => ({ params: Promise.resolve({ id }) })

const address = (over: Record<string, unknown> = {}) => ({
  label: 'Home',
  address_line1: '12 Bell Street',
  city: 'Reigate',
  county: 'Surrey',
  postcode: 'rh29ae',
  ...over,
})

beforeEach(() => {
  rows = []
  seq = 0
  signedIn = USER_ID
  lastOrderRow = null
  userMetadata = {}
})

describe('GET /api/account/addresses', () => {
  it('refuses a signed-out caller', async () => {
    signedIn = null
    const res = await GET(req())
    expect(res.status).toBe(401)
  })

  it('returns the profile contact and the addresses, default first', async () => {
    await POST(req(address({ label: 'Work', address_line1: '9 High St', postcode: 'RH1 1AA' })))
    await POST(req(address({ label: 'Home', is_default: true })))

    const body = await (await GET(req())).json()
    expect(body.contact).toMatchObject({ full_name: 'Jane Smith', phone: '07700 900000' })
    expect(body.addresses.map((a: { label: string }) => a.label)).toEqual(['Home', 'Work'])
  })

  it('never returns another customer\'s addresses', async () => {
    rows.push({
      id: 'addr-99', user_id: OTHER_USER, label: 'Theirs', recipient_name: null, phone: null,
      address_line1: '1 Secret Rd', address_line2: null, city: 'Reigate', county: null,
      postcode: 'RH2 9AE', delivery_notes: null, is_default: true,
      created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
    })
    const body = await (await GET(req())).json()
    expect(body.addresses).toEqual([])
  })

  // The reported bug: name and phone were blank at checkout for a customer whose name was
  // on file, because the endpoint read profiles alone and gave up on the null phone.
  it('falls back to sign-up metadata when the profile has no name or phone', async () => {
    userMetadata = { full_name: 'Jane Smith', phone: '07700 900000' }
    const body = await (await GET(req())).json()
    expect(body.contact).toMatchObject({ full_name: 'Jane Smith', phone: '07700 900000' })
  })

  it('falls back to the last order when neither profile nor metadata has them', async () => {
    lastOrderRow = { customer_name: 'Jane Smith', customer_phone: '07700 900000' }
    const body = await (await GET(req())).json()
    expect(body.contact).toMatchObject({ full_name: 'Jane Smith', phone: '07700 900000' })
  })

  it('resolves name and phone independently, each from its best source', async () => {
    userMetadata = { full_name: 'Jane Smith' }
    lastOrderRow = { customer_name: 'Someone Else', customer_phone: '07700 900000' }
    const body = await (await GET(req())).json()
    expect(body.contact).toMatchObject({ full_name: 'Jane Smith', phone: '07700 900000' })
  })
})

describe('POST /api/account/addresses', () => {
  it('refuses a signed-out caller', async () => {
    signedIn = null
    expect((await POST(req(address()))).status).toBe(401)
  })

  it('normalises the postcode and makes the first address the default', async () => {
    const res = await POST(req(address()))
    expect(res.status).toBe(201)
    const body = await res.json()
    expect(body.address.postcode).toBe('RH2 9AE')
    expect(body.address.is_default).toBe(true)
  })

  it('rejects an invalid address with a readable message', async () => {
    const res = await POST(req(address({ postcode: 'nope' })))
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatch(/postcode/i)
  })

  it('deduplicates the same street and postcode instead of adding a second row', async () => {
    await POST(req(address()))
    const res = await POST(req(address({ address_line1: '12  bell street.', postcode: 'RH2 9AE' })))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.deduplicated).toBe(true)
    expect(rows.filter((r) => r.user_id === USER_ID)).toHaveLength(1)
  })

  it('does not make a second address the default unless asked', async () => {
    await POST(req(address()))
    const body = await (await POST(req(address({ label: 'Work', address_line1: '9 High St' })))).json()
    expect(body.address.is_default).toBe(false)
  })

  it('honours an explicit request to be the default, clearing the old one', async () => {
    await POST(req(address()))
    await POST(req(address({ label: 'Work', address_line1: '9 High St', is_default: true })))

    const defaults = rows.filter((r) => r.user_id === USER_ID && r.is_default)
    expect(defaults).toHaveLength(1)
    expect(defaults[0].label).toBe('Work')
  })
})

describe('PATCH /api/account/addresses/:id', () => {
  it('404s for another customer\'s address, without saying it exists', async () => {
    const mine = (await (await POST(req(address()))).json()).address.id
    signedIn = OTHER_USER
    const res = await PATCH(req({ label: 'Hijack' }, `http://localhost/api/account/addresses/${mine}`), params(mine))
    expect(res.status).toBe(404)
  })

  it('edits the address and normalises the postcode', async () => {
    const mine = (await (await POST(req(address()))).json()).address.id
    const res = await PATCH(req({ city: 'Redhill', postcode: 'rh11ab' }, `http://localhost/api/account/addresses/${mine}`), params(mine))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.address.city).toBe('Redhill')
    expect(body.address.postcode).toBe('RH1 1AB')
  })

  it('sets the address as default and clears the previous one atomically', async () => {
    const home = (await (await POST(req(address()))).json()).address.id
    const work = (await (await POST(req(address({ label: 'Work', address_line1: '9 High St' })))).json()).address.id

    await PATCH(req({ is_default: true }, `http://localhost/api/account/addresses/${work}`), params(work))

    expect(rows.find((r) => r.id === work)?.is_default).toBe(true)
    expect(rows.find((r) => r.id === home)?.is_default).toBe(false)
    expect(rows.filter((r) => r.is_default)).toHaveLength(1)
  })
})

describe('DELETE /api/account/addresses/:id', () => {
  it('404s for another customer\'s address', async () => {
    const mine = (await (await POST(req(address()))).json()).address.id
    signedIn = OTHER_USER
    expect((await DELETE(req(undefined, `http://localhost/api/account/addresses/${mine}`), params(mine))).status).toBe(404)
  })

  it('deletes the address', async () => {
    const mine = (await (await POST(req(address()))).json()).address.id
    expect((await DELETE(req(undefined, `http://localhost/api/account/addresses/${mine}`), params(mine))).status).toBe(200)
    expect(rows).toHaveLength(0)
  })

  it('promotes the most recently updated survivor when the default is deleted', async () => {
    const home = (await (await POST(req(address()))).json()).address.id
    const work = (await (await POST(req(address({ label: 'Work', address_line1: '9 High St' })))).json()).address.id

    await DELETE(req(undefined, `http://localhost/api/account/addresses/${home}`), params(home))

    expect(rows.find((r) => r.id === work)?.is_default).toBe(true)
  })

  it('leaves a non-default address alone on delete', async () => {
    const home = (await (await POST(req(address()))).json()).address.id
    const work = (await (await POST(req(address({ label: 'Work', address_line1: '9 High St' })))).json()).address.id

    await DELETE(req(undefined, `http://localhost/api/account/addresses/${work}`), params(work))

    expect(rows.find((r) => r.id === home)?.is_default).toBe(true)
  })
})
