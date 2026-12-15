import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'

type Perms = { email: string; userId?: string; role: 'owner' | 'staff'; permissions: string[]; isOwner: boolean } | null
let perms: Perms
let order: { id: string; status: string } | null
let existing: { role: string } | null
let driverRow: { id: string } | null
const upserts: Record<string, unknown>[] = []
const deletes: [string, unknown][][] = []

vi.mock('@/lib/get-user-permissions', async (orig) => ({
  ...(await orig<typeof import('@/lib/get-user-permissions')>()),
  getUserPermissions: async () => perms,
}))

vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from: (table: string) => {
      const eqs: [string, unknown][] = []
      let mode = 'select'
      const q: Record<string, unknown> = {
        select: () => q,
        eq: (c: string, v: unknown) => { eqs.push([c, v]); return q },
        delete: () => { mode = 'delete'; return q },
        upsert: async (row: Record<string, unknown>) => { upserts.push(row); return { error: null } },
        maybeSingle: async () => ({
          data: table === 'orders' ? order : table === 'drivers' ? driverRow : existing,
          error: null,
        }),
        then: (resolve: (v: unknown) => unknown) => {
          if (mode === 'delete') deletes.push(eqs)
          return Promise.resolve({ error: null }).then(resolve)
        },
      }
      return q
    },
  },
}))

import { POST, DELETE } from './route'

const ORDER_ID = '11111111-2222-3333-4444-555555555555'
const SUB = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: 'BKey_1', auth: 'auth-1' } }
const req = (method: 'POST' | 'DELETE', body: unknown) =>
  new NextRequest('http://x/api/push/subscribe', { method, body: JSON.stringify(body), headers: { 'user-agent': 'UA' } })
const staff = (permissions: string[], isOwner = false): Perms => ({ email: 's@x', userId: 'user-1', role: isOwner ? 'owner' : 'staff', permissions, isOwner })

beforeEach(() => {
  perms = null; order = { id: ORDER_ID, status: 'preparing' }; existing = null; driverRow = { id: 'drv-1' }
  upserts.length = 0; deletes.length = 0
  vi.stubEnv('NEXT_PUBLIC_VAPID_PUBLIC_KEY', 'BPub')
  vi.stubEnv('VAPID_PRIVATE_KEY', 'priv')
})
afterEach(() => vi.unstubAllEnvs())

describe.each([
  ['admin', ['Dashboard'], ['MenuManager']],
  ['kitchen', ['Kitchen'], ['Driver']],
  ['driver', ['Driver'], ['Kitchen']],
] as const)('POST role %s', (role, allowed, denied) => {
  it('401 when not signed in, nothing saved', async () => {
    expect((await POST(req('POST', { role, subscription: SUB }))).status).toBe(401)
    expect(upserts).toEqual([])
  })
  it('403 without the permission, nothing saved', async () => {
    perms = staff([...denied])
    expect((await POST(req('POST', { role, subscription: SUB }))).status).toBe(403)
    expect(upserts).toEqual([])
  })
  it('200 with the permission (and owners), row carries the user', async () => {
    perms = staff([...allowed])
    expect((await POST(req('POST', { role, subscription: SUB }))).status).toBe(200)
    perms = staff([], true)
    expect((await POST(req('POST', { role, subscription: SUB }))).status).toBe(200)
    expect(upserts[0]).toMatchObject({ role, user_id: 'user-1', endpoint: SUB.endpoint, order_id: null })
    expect(upserts[0].driver_id).toBe(role === 'driver' ? 'drv-1' : null)
  })
})

describe('POST driver', () => {
  it('403 without an active drivers row', async () => {
    perms = staff(['Driver']); driverRow = null
    expect((await POST(req('POST', { role: 'driver', subscription: SUB }))).status).toBe(403)
    expect(upserts).toEqual([])
  })
})

describe('POST customer', () => {
  it('scopes the row to a real, live order with no sign-in', async () => {
    const res = await POST(req('POST', { role: 'customer', orderId: ORDER_ID, subscription: SUB }))
    expect(res.status).toBe(200)
    expect(upserts[0]).toMatchObject({ role: 'customer', order_id: ORDER_ID, user_id: null, driver_id: null })
  })
  it('400 for a malformed order id, 404 for an unknown order, 409 for a finished one', async () => {
    expect((await POST(req('POST', { role: 'customer', orderId: 'nope', subscription: SUB }))).status).toBe(400)
    order = null
    expect((await POST(req('POST', { role: 'customer', orderId: ORDER_ID, subscription: SUB }))).status).toBe(404)
    order = { id: ORDER_ID, status: 'delivered' }
    expect((await POST(req('POST', { role: 'customer', orderId: ORDER_ID, subscription: SUB }))).status).toBe(409)
    expect(upserts).toEqual([])
  })
  it('never replaces a staff device row', async () => {
    existing = { role: 'kitchen' }
    expect((await POST(req('POST', { role: 'customer', orderId: ORDER_ID, subscription: SUB }))).status).toBe(409)
    expect(upserts).toEqual([])
  })
})

describe('POST validation', () => {
  it('400 for an unknown role or an endpoint outside the push services', async () => {
    perms = staff([], true)
    expect((await POST(req('POST', { role: 'root', subscription: SUB }))).status).toBe(400)
    const evil = { ...SUB, endpoint: 'https://169.254.169.254/latest/meta-data' }
    expect((await POST(req('POST', { role: 'admin', subscription: evil }))).status).toBe(400)
    expect(upserts).toEqual([])
  })
  it('503 while VAPID keys are not configured', async () => {
    vi.stubEnv('VAPID_PRIVATE_KEY', '')
    perms = staff([], true)
    expect((await POST(req('POST', { role: 'admin', subscription: SUB }))).status).toBe(503)
  })
})

describe('DELETE', () => {
  it('staff: 401 signed out; otherwise only their own row', async () => {
    expect((await DELETE(req('DELETE', { role: 'kitchen', endpoint: SUB.endpoint }))).status).toBe(401)
    expect(deletes).toEqual([])
    perms = staff(['Kitchen'])
    expect((await DELETE(req('DELETE', { role: 'kitchen', endpoint: SUB.endpoint }))).status).toBe(200)
    expect(deletes[0]).toEqual([['endpoint', SUB.endpoint], ['user_id', 'user-1']])
  })
  it('customer: only that order’s customer row', async () => {
    expect((await DELETE(req('DELETE', { role: 'customer', orderId: ORDER_ID, endpoint: SUB.endpoint }))).status).toBe(200)
    expect(deletes[0]).toEqual([['endpoint', SUB.endpoint], ['role', 'customer'], ['order_id', ORDER_ID]])
  })
})
