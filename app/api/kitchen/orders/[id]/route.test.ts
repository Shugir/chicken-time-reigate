import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import type { UserPermissions } from '@/lib/get-user-permissions'

const { mockGetUserPermissions, mockFrom } = vi.hoisted(() => ({
  mockGetUserPermissions: vi.fn(),
  mockFrom: vi.fn(),
}))

vi.mock('@/lib/get-user-permissions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/get-user-permissions')>()),
  getUserPermissions: mockGetUserPermissions,
}))

vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: mockFrom } }))

import { PATCH } from './route'

const staffWith = (...permissions: string[]): UserPermissions =>
  ({ email: 'staff@newchickentime.com', role: 'staff', permissions, isOwner: false })

const req = () =>
  new NextRequest('http://localhost/api/kitchen/orders/o1', {
    method: 'PATCH',
    body: JSON.stringify({ status: 'ready' }),
  })
const params = { params: Promise.resolve({ id: 'o1' }) }

beforeEach(() => {
  mockGetUserPermissions.mockReset()
  mockFrom.mockReset()
  mockFrom.mockImplementation(() => ({
    update: () => ({ eq: async () => ({ error: null }) }),
  }))
})

describe('PATCH /api/kitchen/orders/[id]', () => {
  it('rejects anonymous callers without touching the order', async () => {
    mockGetUserPermissions.mockResolvedValue(null)
    const res = await PATCH(req(), params)
    expect(res.status).toBe(403)
    expect(mockFrom).not.toHaveBeenCalled()
  })

  it('rejects signed-in users without Kitchen permission', async () => {
    mockGetUserPermissions.mockResolvedValue(staffWith('Deals'))
    const res = await PATCH(req(), params)
    expect(res.status).toBe(403)
    expect(mockFrom).not.toHaveBeenCalled()
  })

  it('lets kitchen staff update the order', async () => {
    mockGetUserPermissions.mockResolvedValue(staffWith('Kitchen'))
    const res = await PATCH(req(), params)
    expect(res.status).toBe(200)
    expect(mockFrom).toHaveBeenCalledWith('orders')
  })
})
