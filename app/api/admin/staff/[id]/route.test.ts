import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const h = vi.hoisted(() => ({ callerRole: 'admin', updates: [] as unknown[] }))

vi.mock('next/headers', () => ({ cookies: vi.fn(async () => ({ getAll: () => [] })) }))
vi.mock('@supabase/ssr', () => ({
  createServerClient: vi.fn(() => ({ auth: { getUser: async () => ({ data: { user: { id: 'caller', email: 'caller@example.com' } } }) } })),
}))
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { role: h.callerRole } }) }) }),
      update: (values: unknown) => {
        h.updates.push(values)
        return { eq: () => ({ select: () => ({ single: async () => ({ data: values, error: null }) }) }) }
      },
    }),
  },
}))

import { PATCH } from './route'

const patch = (body: unknown) =>
  PATCH(new NextRequest('http://localhost/api/admin/staff/s1', { method: 'PATCH', body: JSON.stringify(body) }), {
    params: Promise.resolve({ id: 's1' }),
  })

beforeEach(() => { h.callerRole = 'admin'; h.updates.length = 0 })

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
