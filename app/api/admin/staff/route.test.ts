import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// Runs the real POST handler against a recording fake of supabaseAdmin, so each test can
// assert both the response and exactly which writes happened (and which never did).
const h = vi.hoisted(() => ({
  mockGetUser: vi.fn(),
  sendStaffAddedEmail: vi.fn(async () => {}),
  listUsers: vi.fn(),
  inviteUserByEmail: vi.fn(),
  deleteUser: vi.fn(async () => ({ error: null })),
  // staff_permissions rows by email; the caller's row lives here too.
  staffRows: new Map<string, { id: string; role: string; permissions: string[] }>(),
  profiles: new Map<string, { full_name: string | null; phone: string | null }>(),
  drivers: [] as { id: string; user_id: string; is_active: boolean; name?: string }[],
  writes: [] as { table: string; op: string; payload?: unknown; id?: unknown }[],
}))

vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({ getAll: () => [], set: () => {} })),
}))

vi.mock('@supabase/ssr', () => ({
  createServerClient: vi.fn(() => ({ auth: { getUser: h.mockGetUser } })),
}))

vi.mock('@/lib/email', () => ({ sendStaffAddedEmail: h.sendStaffAddedEmail }))

vi.mock('@/lib/supabase-admin', () => {
  function from(table: string) {
    const filters: Record<string, unknown> = {}
    let op: 'select' | 'insert' | 'update' | 'delete' = 'select'
    let payload: Record<string, unknown> | undefined

    const read = () => {
      if (table === 'staff_permissions') {
        const row = h.staffRows.get(filters.email as string)
        return row ? { ...row, email: filters.email } : null
      }
      if (table === 'profiles') return h.profiles.get(filters.id as string) ?? null
      if (table === 'drivers') return h.drivers.find((d) => d.user_id === filters.user_id) ?? null
      return null
    }

    const write = () => {
      h.writes.push({ table, op, payload, id: filters.id })
      if (op === 'insert' && table === 'staff_permissions') {
        const row = { id: `staff-${h.writes.length}`, ...(payload as { email: string; role: string; permissions: string[] }) }
        h.staffRows.set(row.email, row)
        return { data: row, error: null }
      }
      if (op === 'insert' && table === 'drivers') {
        h.drivers.push({ id: 'd-new', ...(payload as { user_id: string; is_active: boolean }) })
      }
      if (op === 'update' && table === 'drivers') {
        const d = h.drivers.find((x) => x.id === filters.id)
        if (d) Object.assign(d, payload)
      }
      return { data: null, error: null }
    }

    const chain: Record<string, unknown> = {
      select: () => chain,
      order: () => chain,
      ilike: () => chain,
      eq: (col: string, val: unknown) => { filters[col] = val; return chain },
      insert: (p: Record<string, unknown>) => { op = 'insert'; payload = p; return chain },
      update: (p: Record<string, unknown>) => { op = 'update'; payload = p; return chain },
      delete: () => { op = 'delete'; return chain },
      maybeSingle: async () => ({ data: read(), error: null }),
      single: async () => (op === 'select' ? { data: read(), error: null } : write()),
      then: (resolve: (v: unknown) => unknown) =>
        Promise.resolve(op === 'select' ? { data: [], error: null } : write()).then(resolve),
    }
    return chain
  }

  return {
    supabaseAdmin: {
      from: vi.fn(from),
      auth: { admin: { listUsers: h.listUsers, inviteUserByEmail: h.inviteUserByEmail, deleteUser: h.deleteUser } },
    },
  }
})

import { POST, GET } from './route'
import { ALREADY_STAFF_MESSAGE } from '@/lib/staff/promote'

const CUSTOMER = { id: 'cust-1', email: 'jane@example.com', user_metadata: {} }

const signedInAs = (email: string | null, row?: { role: string; permissions?: string[] }) => {
  h.mockGetUser.mockResolvedValue({ data: { user: email ? { id: 'caller', email } : null } })
  if (email && row) h.staffRows.set(email, { id: 'caller-row', role: row.role, permissions: row.permissions ?? [] })
}

const post = (body: Record<string, unknown>) =>
  POST(new NextRequest('http://localhost/api/admin/staff', { method: 'POST', body: JSON.stringify(body) }))

beforeEach(() => {
  h.mockGetUser.mockReset()
  h.sendStaffAddedEmail.mockClear()
  h.inviteUserByEmail.mockReset()
  h.deleteUser.mockClear()
  h.staffRows.clear()
  h.profiles.clear()
  h.drivers.length = 0
  h.writes.length = 0
  h.listUsers.mockResolvedValue({ data: { users: [CUSTOMER] }, error: null })
  h.profiles.set(CUSTOMER.id, { full_name: 'Jane Smith', phone: '07700 900000' })
})

describe('POST /api/admin/staff, auth', () => {
  it('401 when signed out', async () => {
    signedInAs(null)
    expect((await post({ email: 'x@example.com' })).status).toBe(401)
    expect(h.writes).toEqual([])
  })

  it('403 for a signed-in customer or non-admin staff', async () => {
    signedInAs('cust@example.com')
    expect((await post({ email: 'x@example.com' })).status).toBe(403)
    signedInAs('kitchen@example.com', { role: 'kitchen', permissions: ['Kitchen', 'UserControl'] })
    expect((await post({ email: 'x@example.com' })).status).toBe(403)
    expect(h.writes).toEqual([])
  })

  it('GET follows the same 401 / 403 rule', async () => {
    signedInAs(null)
    expect((await GET(new NextRequest('http://localhost/api/admin/staff'))).status).toBe(401)
    signedInAs('cust@example.com')
    expect((await GET(new NextRequest('http://localhost/api/admin/staff'))).status).toBe(403)
  })
})

describe('POST /api/admin/staff, existing customer', () => {
  beforeEach(() => signedInAs('owner@example.com', { role: 'owner' }))

  it('409 EXISTING_CUSTOMER without confirmPromote, and changes nothing', async () => {
    const res = await post({ email: ' Jane@Example.com ', role: 'manager', permissions: ['Dashboard'] })
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ code: 'EXISTING_CUSTOMER', customerName: 'Jane Smith', email: 'jane@example.com' })
    expect(h.writes).toEqual([])
    expect(h.staffRows.has('jane@example.com')).toBe(false)
    expect(h.inviteUserByEmail).not.toHaveBeenCalled()
    expect(h.sendStaffAddedEmail).not.toHaveBeenCalled()
  })

  it('promotes with confirmPromote: staff row linked to the same auth user, email sent, account intact', async () => {
    const res = await post({ email: 'jane@example.com', role: 'manager', permissions: ['Dashboard', 'Kitchen'], confirmPromote: true })
    expect(res.status).toBe(201)
    expect(await res.json()).toMatchObject({ email: 'jane@example.com', role: 'manager', promoted: true })
    expect(h.staffRows.get('jane@example.com')).toMatchObject({ role: 'manager', permissions: ['Dashboard', 'Kitchen'], user_id: 'cust-1' })
    // Only the staff row was written: no invite, no auth deletion, no order/profile writes.
    expect(h.writes.map((w) => `${w.op}:${w.table}`)).toEqual(['insert:staff_permissions'])
    expect(h.inviteUserByEmail).not.toHaveBeenCalled()
    expect(h.deleteUser).not.toHaveBeenCalled()
    expect(h.sendStaffAddedEmail).toHaveBeenCalledWith('jane@example.com', expect.objectContaining({
      name: 'Jane Smith', roleLabel: 'Manager', portalPath: '/admin',
    }))
  })

  it('driver promotion creates an active drivers row and grants the Driver permission', async () => {
    const res = await post({ email: 'jane@example.com', role: 'driver', permissions: [], confirmPromote: true })
    expect(res.status).toBe(201)
    expect(h.staffRows.get('jane@example.com')?.permissions).toEqual(['Driver'])
    expect(h.drivers).toEqual([expect.objectContaining({ user_id: 'cust-1', is_active: true, name: 'Jane Smith' })])
    expect(h.sendStaffAddedEmail).toHaveBeenCalledWith('jane@example.com', expect.objectContaining({ portalPath: '/driver' }))
    expect(h.deleteUser).not.toHaveBeenCalled()
  })

  it('driver promotion re-activates an existing paused drivers row instead of adding one', async () => {
    h.drivers.push({ id: 'd-old', user_id: 'cust-1', is_active: false })
    expect((await post({ email: 'jane@example.com', role: 'driver', confirmPromote: true })).status).toBe(201)
    expect(h.drivers).toEqual([expect.objectContaining({ id: 'd-old', is_active: true })])
  })
})

describe('POST /api/admin/staff, hard blocks', () => {
  it('blocks an email that is already staff', async () => {
    signedInAs('owner@example.com', { role: 'owner' })
    h.staffRows.set('jane@example.com', { id: 's1', role: 'kitchen', permissions: ['Kitchen'] })
    const res = await post({ email: 'jane@example.com', role: 'manager', confirmPromote: true })
    expect(res.status).toBe(409)
    expect((await res.json()).error).toBe(ALREADY_STAFF_MESSAGE)
    expect(h.writes).toEqual([])
  })

  it('blocks an email that is already an owner', async () => {
    signedInAs('owner@example.com', { role: 'owner' })
    h.staffRows.set('jane@example.com', { id: 's1', role: 'owner', permissions: [] })
    const res = await post({ email: 'jane@example.com', role: 'staff' })
    expect(res.status).toBe(409)
    expect((await res.json()).error).toBe(ALREADY_STAFF_MESSAGE)
  })

  it('403 when a non-owner admin promotes a customer to owner', async () => {
    signedInAs('admin@example.com', { role: 'admin', permissions: ['UserControl'] })
    const res = await post({ email: 'jane@example.com', role: 'owner', confirmPromote: true })
    expect(res.status).toBe(403)
    expect(h.writes).toEqual([])
    expect(h.sendStaffAddedEmail).not.toHaveBeenCalled()
  })

  it('403 when a non-owner grants a permission they do not hold', async () => {
    signedInAs('admin@example.com', { role: 'admin', permissions: ['UserControl', 'Kitchen'] })
    const res = await post({ email: 'jane@example.com', role: 'staff', permissions: ['Kitchen', 'Refunds'], confirmPromote: true })
    expect(res.status).toBe(403)
    expect(h.writes).toEqual([])
  })

  it('an admin may promote within their own permissions', async () => {
    signedInAs('admin@example.com', { role: 'admin', permissions: ['UserControl', 'Kitchen'] })
    expect((await post({ email: 'jane@example.com', role: 'kitchen', permissions: ['Kitchen'], confirmPromote: true })).status).toBe(201)
  })
})

describe('POST /api/admin/staff, brand-new email', () => {
  it('keeps the invite flow', async () => {
    signedInAs('owner@example.com', { role: 'owner' })
    h.inviteUserByEmail.mockResolvedValue({ data: { user: { id: 'new-1' } }, error: null })
    const res = await post({ email: 'new@example.com', role: 'kitchen', permissions: ['Kitchen'] })
    expect(res.status).toBe(201)
    expect(h.inviteUserByEmail).toHaveBeenCalledWith('new@example.com')
    expect(h.staffRows.get('new@example.com')).toMatchObject({ role: 'kitchen', user_id: 'new-1' })
    expect(h.sendStaffAddedEmail).not.toHaveBeenCalled()
  })

  it('403 when a non-owner admin invites a new owner, and sends no invite', async () => {
    signedInAs('admin@example.com', { role: 'admin', permissions: ['UserControl'] })
    const res = await post({ email: 'new@example.com', role: 'owner' })
    expect(res.status).toBe(403)
    expect(h.inviteUserByEmail).not.toHaveBeenCalled()
    expect(h.writes).toEqual([])
  })
})
