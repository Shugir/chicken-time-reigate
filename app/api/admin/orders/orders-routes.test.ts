import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'
import type { UserPermissions } from '@/lib/get-user-permissions'
import { effectivePermissions, type StaffRole } from '@/lib/staff/promote'

const h = vi.hoisted(() => ({
  perms: vi.fn(),
  order: null as { status: string; order_type: string } | null,
  driver: null as { id: string } | null,
  driverFilters: [] as unknown[][],
  tables: [] as string[],
  accept: vi.fn(), reject: vi.fn(), kitchen: vi.fn(), dispatch: vi.fn(),
}))

vi.mock('@/lib/get-user-permissions', async (original) => ({
  ...(await original<typeof import('@/lib/get-user-permissions')>()),
  getUserPermissions: h.perms,
}))
vi.mock('@/lib/orders/transitions', () => ({
  acceptOrder: h.accept, rejectOrder: h.reject, updateFromKitchen: h.kitchen, updateFromDispatch: h.dispatch,
}))
vi.mock('@/lib/vouchers/lifecycle', () => ({ ordersWithVoucher: async () => new Set(['o1']) }))
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from(table: string) {
      h.tables.push(table)
      const q: Record<string, unknown> = {}
      for (const m of ['select', 'order', 'in', 'or', 'neq', 'range']) q[m] = () => q
      q.eq = (...a: unknown[]) => { if (table === 'drivers') h.driverFilters.push(a); return q }
      q.maybeSingle = async () => ({ data: table === 'drivers' ? h.driver : h.order, error: null })
      q.then = (resolve: (r: unknown) => unknown) => resolve(table === 'drivers'
        ? { data: [{ id: 'd1', name: 'Sam', status: 'available' }], error: null }
        : { data: [{ id: 'o1', status: 'ready', total_amount: '12.50', created_at: '2026-12-27T12:00:00Z' }], count: 51, error: null })
      return q
    },
  },
}))

import { GET } from './route'
import { PATCH } from './[id]/route'

/** What getUserPermissions gives for a staff row. */
const staff = (role: StaffRole, ...permissions: string[]): UserPermissions =>
  ({ email: 's@x.test', role, permissions: effectivePermissions(role, permissions), isOwner: role === 'owner' })
const patch = (body: unknown) =>
  PATCH(new NextRequest('http://x/', { method: 'PATCH', body: JSON.stringify(body) }), { params: Promise.resolve({ id: 'o1' }) })
const list = () => GET(new NextRequest('http://x/api/admin/orders'))
const steps = [h.accept, h.reject, h.kitchen, h.dispatch]

beforeEach(() => {
  h.order = { status: 'preparing', order_type: 'delivery' }
  h.driver = { id: 'd1' }
  h.driverFilters.length = h.tables.length = 0
  for (const fn of steps) fn.mockReset().mockImplementation(async () => NextResponse.json({ success: true }))
  h.perms.mockReset().mockResolvedValue(staff('staff', 'OrdersDispatch'))
})

describe('PATCH /api/admin/orders/[id] permission', () => {
  it.each([
    ['nobody signed in', null, 401],
    ['staff who may only view orders', staff('staff', 'Orders'), 403],
    ['a manager without the permission', staff('manager', 'Orders', 'Receipts', 'DispatchController'), 403],
    ['kitchen and fleet staff without it', staff('kitchen', 'Kitchen', 'Fleet'), 403],
  ])('refuses %s before reading the order', async (_who, perms, status) => {
    h.perms.mockResolvedValue(perms)
    expect((await patch({ action: 'ready' })).status).toBe(status)
    expect(h.tables).toEqual([])
    for (const fn of steps) expect(fn).not.toHaveBeenCalled()
  })

  it.each([
    ['staff with the permission', staff('staff', 'OrdersDispatch')],
    ['an admin with nothing ticked', staff('admin')],
    ['an owner', staff('owner')],
  ])('allows %s', async (_who, perms) => {
    h.perms.mockResolvedValue(perms)
    expect((await patch({ action: 'ready' })).status).toBe(200)
    expect(h.kitchen.mock.calls).toEqual([['o1', { status: 'ready' }]])
  })
})

describe('PATCH /api/admin/orders/[id] steps run the /ops transitions', () => {
  it('accept', async () => {
    h.order = { status: 'pending_approval', order_type: 'delivery' }
    await patch({ action: 'accept' })
    expect(h.accept.mock.calls).toEqual([['o1']])
  })

  it('cancel before acceptance releases the card, like Reject', async () => {
    h.order = { status: 'pending_approval', order_type: 'delivery' }
    await patch({ action: 'cancel', reinstate_voucher: false })
    expect(h.reject.mock.calls).toEqual([['o1', { action: 'cancel', reinstate_voucher: false }]])
    expect(h.dispatch).not.toHaveBeenCalled()
  })

  it('cancel after acceptance is the Dispatch cancel', async () => {
    await patch({ action: 'cancel', reinstate_voucher: false })
    expect(h.dispatch.mock.calls).toEqual([[{ order_id: 'o1', action: 'cancel', reinstate_voucher: false }]])
    expect(h.reject).not.toHaveBeenCalled()
  })

  it.each(['ready', 'dispatched', 'returned'])('assign on a %s delivery', async (status) => {
    h.order = { status, order_type: 'delivery' }
    await patch({ action: 'assign', driver_id: 'd1' })
    expect(h.driverFilters).toContainEqual(['is_active', true])
    expect(h.dispatch.mock.calls).toEqual([[{ order_id: 'o1', driver_id: 'd1' }]])
  })

  it.each([['ready', 'pickup'], ['dispatched', 'delivery']])('complete on a %s %s order', async (status, order_type) => {
    h.order = { status, order_type }
    await patch({ action: 'complete' })
    expect(h.dispatch.mock.calls).toEqual([[{ order_id: 'o1', action: 'delivered' }]])
  })
})

describe('PATCH /api/admin/orders/[id] refusals', () => {
  it.each([
    ['an unknown action', { action: 'refund' }, 400],
    ['no body', null, 400],
    ['a step the order has already passed', { action: 'accept' }, 409],
    ['a driver before the food is ready', { action: 'assign', driver_id: 'd1' }, 409],
  ])('%s', async (_name, body, status) => {
    expect((await patch(body)).status).toBe(status)
    for (const fn of steps) expect(fn).not.toHaveBeenCalled()
  })

  it('a missing order', async () => {
    h.order = null
    expect((await patch({ action: 'ready' })).status).toBe(404)
  })

  it('no driver chosen, or one who is not active', async () => {
    h.order = { status: 'ready', order_type: 'delivery' }
    expect((await patch({ action: 'assign' })).status).toBe(400)
    h.driver = null
    expect((await patch({ action: 'assign', driver_id: 'gone' })).status).toBe(409)
    expect(h.dispatch).not.toHaveBeenCalled()
  })
})

describe('GET /api/admin/orders', () => {
  it('needs the Orders permission', async () => {
    h.perms.mockResolvedValue(null)
    expect((await list()).status).toBe(401)
    h.perms.mockResolvedValue(staff('staff', 'Receipts'))
    expect((await list()).status).toBe(403)
    expect(h.tables).toEqual([])
  })

  it('shows orders to view-only staff, without the driver list', async () => {
    h.perms.mockResolvedValue(staff('staff', 'Orders'))
    const body = await (await list()).json()
    expect(body).toMatchObject({ orders: [{ id: 'o1', total_amount: 12.5, has_voucher: true }], drivers: [], total: 51, pages: 2 })
    expect(h.tables).not.toContain('drivers')
  })

  it('gives staff who manage orders the active drivers', async () => {
    expect((await (await list()).json()).drivers).toEqual([{ id: 'd1', name: 'Sam', status: 'available' }])
    expect(h.driverFilters).toContainEqual(['is_active', true])
  })
})
