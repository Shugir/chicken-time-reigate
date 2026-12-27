import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import type { UserPermissions } from '@/lib/get-user-permissions'
import { effectivePermissions, type StaffRole } from '@/lib/staff/promote'

type Row = Record<string, unknown>
const ID = '11111111-1111-4111-8111-111111111111'
const ADDRESS = '22222222-2222-4222-8222-222222222222'
const TIER = '33333333-3333-4333-8333-333333333333'

const h = vi.hoisted(() => ({
  perms: vi.fn(), adjust: vi.fn(), reset: vi.fn(),
  staffRole: null as string | null,
  rows: [] as Row[],
  /** Every database call, in order: rpc names and table writes. */
  calls: [] as { op: string; args: Row }[],
  addresses: [] as Row[],
  updateError: null as { code: string } | null,
  auditError: null as { message: string } | null,
}))

vi.mock('@/lib/get-user-permissions', async (original) => ({
  ...(await original<typeof import('@/lib/get-user-permissions')>()), getUserPermissions: h.perms,
}))
vi.mock('@/lib/loyalty/adjust-points', () => ({ adjustPoints: h.adjust }))
vi.mock('@/lib/vouchers/wallet-server', () => ({ loadWallet: async () => ({ available: [], upcoming: [], used: [], expired: [], totalSavedPence: 0 }) }))
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    auth: { resetPasswordForEmail: h.reset },
    async rpc(op: string, args: Row) {
      h.calls.push({ op, args })
      if (op === 'admin_update_customer') return { data: null, error: h.updateError }
      const all = args.p_id ? [{ id: ID, email: 'jo@x.test', staff_role: h.staffRole, total: 1 }].filter((r) => r.id === args.p_id) : h.rows
      const from = Number(args.p_offset ?? 0)
      return { data: all.slice(from, from + Number(args.p_limit ?? 25)), error: null }
    },
    from(table: string) {
      const q: Record<string, unknown> = {}
      let result: unknown = table === 'customer_addresses' ? h.addresses : []
      let error: unknown = null
      const filters: Row = {}
      for (const m of ['select', 'order', 'neq']) q[m] = () => q
      q.eq = (k: string, v: unknown) => { filters[k] = v; return q }
      for (const m of ['insert', 'update', 'delete']) {
        q[m] = (args: Row = {}) => {
          h.calls.push({ op: `${m} ${table}`, args })
          if (table === 'customer_admin_actions') error = h.auditError
          result = { id: 'new' }
          return q
        }
      }
      q.single = async () => ({ data: result, error })
      q.maybeSingle = async () => ({ data: h.addresses.find((a) => a.id === filters.id) ?? null, error })
      q.then = (resolve: (r: unknown) => unknown) => resolve({ data: result, error })
      return q
    },
  },
}))

import { POST as search } from './route'
import { POST as exportCsv } from './export/route'
import { GET as detail, PATCH as change } from './[id]/route'
import { POST as addAddress } from './[id]/addresses/route'
import { DELETE as deleteAddress, PATCH as editAddress } from './[id]/addresses/[addressId]/route'
import { POST as passwordReset } from './[id]/password-reset/route'
import { POST as points } from './[id]/points/route'

const staff = (role: StaffRole, ...permissions: string[]): UserPermissions =>
  ({ email: 's@x.test', userId: 'staff-1', role, permissions: effectivePermissions(role, permissions), isOwner: role === 'owner' })
type Handler = (request: NextRequest, context: { params: Promise<never> }) => Promise<Response>
const call = (handler: unknown, body: Row = {}, params: Row = { id: ID, addressId: ADDRESS }) =>
  (handler as Handler)(new NextRequest('http://shop.test/api', { method: 'POST', body: JSON.stringify(body) }), { params: Promise.resolve(params as never) })
const ops = () => h.calls.map((c) => c.op)
const audits = () => h.calls.filter((c) => c.op === 'insert customer_admin_actions').map((c) => c.args)
const address = { address_line1: '1 High St', city: 'Reigate', postcode: 'rh29ae' }

const CHANGES: [string, unknown, Row][] = [
  ['editing', change, { full_name: 'Jo' }],
  ['suspending', change, { is_suspended: true, reason: 'x' }],
  ['adding an address', addAddress, address],
  ['editing an address', editAddress, address],
  ['deleting an address', deleteAddress, {}],
  ['a password reset', passwordReset, {}],
  ['points', points, { delta: 5, reason: 'x' }],
]

beforeEach(() => {
  h.staffRole = null; h.updateError = null; h.auditError = null; h.rows = []; h.calls.length = 0
  h.addresses = [{ id: ADDRESS, address_line1: '9 Old Rd', city: 'Reigate', postcode: 'RH2 1AA', is_default: true, updated_at: '2026-01-01' }]
  h.adjust.mockReset().mockResolvedValue({ ok: true, balance: 25, applied: 5 })
  h.reset.mockReset().mockResolvedValue({ error: null })
  h.perms.mockReset().mockResolvedValue(staff('manager', 'Customers', 'Loyalty'))
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('who may use it', () => {
  const all: [string, unknown, Row][] = [['search', search, {}], ['export', exportCsv, {}], ['the panel', detail, {}], ...CHANGES]
  it.each(all)('%s: 401 signed out and 403 without Customers, before touching anything', async (_name, handler, body) => {
    h.perms.mockResolvedValue(null)
    expect((await call(handler, body)).status).toBe(401)
    h.perms.mockResolvedValue(staff('manager', 'Loyalty', 'Vouchers', 'UserControl', 'Orders'))
    expect((await call(handler, body)).status).toBe(403)
    expect(h.calls).toEqual([])
    expect(h.adjust).not.toHaveBeenCalled()
    expect(h.reset).not.toHaveBeenCalled()
  })

  it.each(CHANGES)('%s a staff account needs an owner or admin, and an owner’s needs an owner', async (_name, handler, body) => {
    h.staffRole = 'kitchen'
    expect((await call(handler, body)).status).toBe(403)
    expect(ops()).toEqual(['admin_customer_directory'])
    h.perms.mockResolvedValue(staff('admin', 'Loyalty'))
    expect((await call(handler, body)).status).toBeLessThan(300)
    h.staffRole = 'owner'
    expect((await call(handler, body)).status).toBe(403)
    h.perms.mockResolvedValue(staff('owner'))
    expect((await call(handler, body)).status).toBeLessThan(300)
  })

  it.each(CHANGES)('%s: 404 for a customer who does not exist', async (_name, handler, body) => {
    expect((await call(handler, body, { id: TIER, addressId: ADDRESS })).status).toBe(404)
    expect((await call(handler, body, { id: 'nonsense', addressId: ADDRESS })).status).toBe(404)
  })

  it('points and tier also need Loyalty', async () => {
    h.perms.mockResolvedValue(staff('manager', 'Customers'))
    expect((await call(points, { delta: 5, reason: 'x' })).status).toBe(403)
    expect((await call(change, { tier: 'auto' })).status).toBe(403)
    // Not even alongside something they may change.
    expect((await call(change, { full_name: 'Jo', tier: TIER })).status).toBe(403)
    expect(ops()).not.toContain('admin_update_customer')
    expect((await call(change, { full_name: 'Jo' })).status).toBe(200)
  })
})

describe('search and export', () => {
  it('pages the directory', async () => {
    h.rows = Array.from({ length: 30 }, (_, i) => ({ id: `c${i}`, total: 30 }))
    const body = await (await call(search, { q: 'RH2', page: 2, orders: 'vip' })).json()
    expect(h.calls[0].args).toMatchObject({ p_text: 'RH2', p_postcode: 'RH2', p_orders: 'vip', p_limit: 25, p_offset: 25 })
    expect(body).toMatchObject({ total: 30, page: 2, pages: 2 })
    expect(body.customers).toHaveLength(5)
  })

  it('exports past the API’s 1000 row limit, and records it without the search', async () => {
    h.rows = Array.from({ length: 2300 }, (_, i) => ({ id: `c${i}`, email: `c${i}@x.test`, marketing: 'opted_in', joined_at: '2026-01-01T00:00:00Z' }))
    const res = await call(exportCsv, { q: 'jo smith', status: 'suspended' })
    expect(res.headers.get('Content-Disposition')).toMatch(/customers-\d{4}-\d\d-\d\d\.csv/)
    expect((await res.text()).trim().split('\r\n')).toHaveLength(2301)
    expect(audits()).toEqual([{
      customer_id: null, actor_id: 'staff-1', actor_email: 's@x.test', action: 'export',
      detail: { rows: 2300, searched: true, p_orders: 'all', p_tier: null, p_marketing: 'all', p_status: 'suspended' },
    }])
  })

  it('hands nothing over when it cannot be recorded', async () => {
    h.auditError = { message: 'down' }
    expect((await call(exportCsv)).status).toBe(500)
  })
})

describe('changing a customer', () => {
  it('passes only the checked fields on, with who and why', async () => {
    expect((await call(change, { is_suspended: true, reason: 'Chargeback', loyalty_points: 999 })).status).toBe(200)
    expect(h.calls.at(-1)).toEqual({ op: 'admin_update_customer', args: {
      p_customer: ID, p_actor: 'staff-1', p_actor_email: 's@x.test', p_changes: { is_suspended: true }, p_reason: 'Chargeback',
    } })
  })
  it('refuses a bad value, and a tier that has gone', async () => {
    expect((await call(change, { phone: '1' })).status).toBe(400)
    h.updateError = { code: '23503' }
    expect((await call(change, { tier: TIER })).status).toBe(409)
  })
  it('wants a reason for points, and records what was applied', async () => {
    expect((await call(points, { delta: 5 })).status).toBe(400)
    expect(h.adjust).not.toHaveBeenCalled()
    expect((await call(points, { delta: 5, reason: ' Goodwill ' })).status).toBe(200)
    expect(h.adjust).toHaveBeenCalledWith(ID, 5, 'Goodwill')
    expect(audits()[0]).toMatchObject({ action: 'points', detail: { points: 5, balance: 25, reason: 'Goodwill' } })
  })
  it('does not call points a failure when only the record failed', async () => {
    h.auditError = { message: 'down' }
    expect((await call(points, { delta: 5, reason: 'x' })).status).toBe(200)
  })
  it('sends the reset to the account’s own email and never returns a link', async () => {
    const res = await call(passwordReset, { email: 'attacker@x.test' })
    expect(h.reset).toHaveBeenCalledWith('jo@x.test', { redirectTo: 'http://shop.test/reset-password' })
    expect(await res.json()).toEqual({ ok: true })
    h.reset.mockResolvedValue({ error: { status: 429 } })
    expect((await call(passwordReset)).status).toBe(429)
  })
})

describe('addresses', () => {
  it('adds one, making a first address the default', async () => {
    h.addresses = []
    expect((await call(addAddress, address)).status).toBe(201)
    expect(h.calls.find((c) => c.op === 'insert customer_addresses')?.args).toMatchObject({ user_id: ID, postcode: 'RH2 9AE', is_default: false })
    expect(h.calls.at(-1)).toEqual({ op: 'update customer_addresses', args: { is_default: true } })
    expect(audits()[0]).toMatchObject({ action: 'address_added', detail: { to: '1 High St, Reigate, RH2 9AE' } })
  })
  it('refuses a copy and a bad postcode', async () => {
    expect((await call(addAddress, { ...address, address_line1: '9 old rd', postcode: 'RH21AA' })).status).toBe(409)
    expect((await call(addAddress, { ...address, postcode: 'nope' })).status).toBe(400)
  })
  it('records an edit and a delete with the old address', async () => {
    expect((await call(editAddress, address)).status).toBe(200)
    expect((await call(deleteAddress)).status).toBe(200)
    expect(audits().map((a) => a.detail)).toEqual([
      { from: '9 Old Rd, Reigate, RH2 1AA', to: '1 High St, Reigate, RH2 9AE' }, { from: '9 Old Rd, Reigate, RH2 1AA' },
    ])
  })
  it('404s for an address that is not theirs', async () => {
    h.addresses = []
    expect((await call(editAddress, address)).status).toBe(404)
    expect((await call(deleteAddress)).status).toBe(404)
  })
})
