import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

let perms: { email: string; role: string; permissions: string[]; isOwner: boolean } | null
const load = vi.fn()

vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: {} }))
vi.mock('@/lib/get-user-permissions', async (orig) => ({
  ...(await orig<typeof import('@/lib/get-user-permissions')>()),
  getUserPermissions: async () => perms,
}))
vi.mock('@/lib/reports/load', () => ({ loadReportInput: (...a: unknown[]) => load(...a) }))

import { GET } from './route'

const store = { name: 'New Chicken Time', address: null, phone: null, vatNumber: null, vatRate: null }
const get = (qs: string) => GET(new NextRequest(`http://x/api/admin/reports/builder?${qs}`))

beforeEach(() => {
  perms = { email: 'manager@x', role: 'staff', permissions: ['Reports'], isOwner: false }
  load.mockReset()
  load.mockImplementation(async (_r: string, range: { from: string; to: string }, bucket: string) => ({
    input: { range, bucket, vatRate: null, orders: [], refunds: [], expenses: [], driverNames: {}, dealNames: {}, itemCategories: {} }, store,
  }))
})

describe('GET /api/admin/reports/builder', () => {
  it('401 / 403 before loading anything', async () => {
    perms = null
    expect((await get('from=2026-12-01&to=2026-12-31')).status).toBe(401)
    perms = { email: 'k@x', role: 'staff', permissions: ['Kitchen'], isOwner: false }
    expect((await get('from=2026-12-01&to=2026-12-31')).status).toBe(403)
    expect(load).not.toHaveBeenCalled()
  })
  it('200 with every block part, the store header and who prepared it', async () => {
    const res = await get('from=2026-12-01&to=2026-12-31&bucket=week')
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(Object.keys(body.parts.sections)).toEqual(expect.arrayContaining(['sales_day', 'sales_week', 'sales_month', 'pnl', 'drivers', 'top_products']))
    expect(body.parts.kpis.order_count.value).toBe(0)
    expect(body.meta.preparedBy).toBe('manager@x')
    expect(load).toHaveBeenCalledWith('sales', { from: '2026-12-01', to: '2026-12-31' }, 'week')
  })
  it('400 for bad or reversed dates', async () => {
    expect((await get('from=2026-12-31&to=2026-12-01')).status).toBe(400)
    expect((await get('from=nope&to=2026-12-01')).status).toBe(400)
    expect(load).not.toHaveBeenCalled()
  })
})
