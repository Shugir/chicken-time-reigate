import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

type Target = { email: string; role: string } | null

const h = vi.hoisted(() => ({
  callerRole: 'admin',
  target: null as Target,
  targetError: null as { message: string } | null,
  updates: [] as unknown[],
  deletes: [] as string[],
  deletedUsers: [] as string[],
}))

vi.mock('next/headers', () => ({ cookies: vi.fn(async () => ({ getAll: () => [] })) }))
vi.mock('@supabase/ssr', () => ({
  createServerClient: vi.fn(() => ({ auth: { getUser: async () => ({ data: { user: { id: 'caller', email: 'caller@example.com' } } }) } })),
}))
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from: () => ({
      select: () => ({
        eq: (column: string) => ({
          // The caller is looked up by email, the staff member being changed by id.
          maybeSingle: async () => column === 'email'
            ? { data: { role: h.callerRole }, error: null }
            : { data: h.targetError ? null : h.target, error: h.targetError },
        }),
      }),
      update: (values: unknown) => {
        h.updates.push(values)
        return { eq: () => ({ select: () => ({ single: async () => ({ data: values, error: null }) }) }) }
      },
      delete: () => ({
        eq: async (_column: string, id: string) => {
          h.deletes.push(id)
          return { error: null }
        },
      }),
    }),
    auth: {
      admin: {
        listUsers: async () => ({ data: { users: h.target ? [{ id: 'auth-1', email: h.target.email }] : [] } }),
        deleteUser: async (id: string) => { h.deletedUsers.push(id) },
      },
    },
  },
}))

import { DELETE, PATCH } from './route'

const params = { params: Promise.resolve({ id: 's1' }) }
const patch = (body: unknown) =>
  PATCH(new NextRequest('http://localhost/api/admin/staff/s1', { method: 'PATCH', body: JSON.stringify(body) }), params)
const remove = () => DELETE(new NextRequest('http://localhost/api/admin/staff/s1', { method: 'DELETE' }), params)

beforeEach(() => {
  h.callerRole = 'admin'
  h.target = { email: 'target@example.com', role: 'staff' }
  h.targetError = null
  h.updates.length = 0
  h.deletes.length = 0
  h.deletedUsers.length = 0
})

describe('PATCH /api/admin/staff/[id], owner role', () => {
  it('403 when an admin gives someone the owner role, and saves nothing', async () => {
    const res = await patch({ role: 'owner', permissions: [] })
    expect(res.status).toBe(403)
    expect((await res.json()).error).toBe('Only an owner can make someone an owner')
    expect(h.updates).toEqual([])
  })

  it('an admin can still set any other role', async () => {
    expect((await patch({ role: 'manager', permissions: ['Orders'] })).status).toBe(200)
    expect(h.updates).toEqual([{ role: 'manager', permissions: ['Orders'] }])
  })

  it('an owner can make another owner', async () => {
    h.callerRole = 'owner'
    expect((await patch({ role: 'owner' })).status).toBe(200)
    expect(h.updates).toEqual([{ role: 'owner' }])
  })
})

describe('/api/admin/staff/[id], changing an owner account', () => {
  beforeEach(() => { h.target = { email: 'boss@example.com', role: 'owner' } })

  it.each([
    ['demotes', { role: 'staff', permissions: [] }],
    ['edits the permissions of', { permissions: ['Orders'] }],
  ])('403 when an admin %s an owner, and saves nothing', async (_what, body) => {
    const res = await patch(body)
    expect(res.status).toBe(403)
    expect((await res.json()).error).toBe('Only an owner can change or remove an owner')
    expect(h.updates).toEqual([])
  })

  it('403 when an admin removes an owner, and deletes neither the staff row nor the login', async () => {
    const res = await remove()
    expect(res.status).toBe(403)
    expect((await res.json()).error).toBe('Only an owner can change or remove an owner')
    expect(h.deletes).toEqual([])
    expect(h.deletedUsers).toEqual([])
  })

  it('an owner can demote or remove another owner', async () => {
    h.callerRole = 'owner'
    expect((await patch({ role: 'admin' })).status).toBe(200)
    expect(h.updates).toEqual([{ role: 'admin' }])
    expect((await remove()).status).toBe(204)
    expect(h.deletes).toEqual(['s1'])
  })
})

describe('/api/admin/staff/[id], looking up the staff member', () => {
  it('an admin can still remove anyone who is not an owner, login included', async () => {
    expect((await remove()).status).toBe(204)
    expect(h.deletes).toEqual(['s1'])
    expect(h.deletedUsers).toEqual(['auth-1'])
  })

  it('changes nothing when the current role cannot be read', async () => {
    h.targetError = { message: 'database down' }
    expect((await patch({ role: 'staff' })).status).toBe(500)
    expect((await remove()).status).toBe(500)
    expect(h.updates).toEqual([])
    expect(h.deletes).toEqual([])
  })

  it('404 when the staff member no longer exists', async () => {
    h.target = null
    expect((await patch({ role: 'staff' })).status).toBe(404)
    expect((await remove()).status).toBe(404)
  })
})
