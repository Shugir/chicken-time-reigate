import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

let perms: { email: string; role: string; permissions: string[]; isOwner: boolean } | null
const load = vi.fn()
const send = vi.fn()

vi.mock('@/lib/get-user-permissions', async (orig) => ({
  ...(await orig<typeof import('@/lib/get-user-permissions')>()),
  getUserPermissions: async () => perms,
}))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: {} }))
vi.mock('@/lib/reports/load', () => ({ loadReportInput: (...a: unknown[]) => load(...a) }))
vi.mock('@/lib/printer', () => ({ generateReportBuffer: () => Buffer.from('x'), sendToPrinter: (...a: unknown[]) => send(...a) }))

import { GET } from './route'
import { POST as PRINT } from './print/route'

const store = { name: 'Chicken Time', address: null, phone: null, vatNumber: null, vatRate: null }
const emptyInput = (range: { from: string; to: string }) => ({
  range, bucket: 'day', vatRate: null, orders: [], refunds: [], expenses: [], driverNames: {}, dealNames: {}, itemCategories: {},
})
const get = (qs: string) => GET(new NextRequest(`http://x/api/admin/reports?${qs}`))
const print = (b: unknown) => PRINT(new NextRequest('http://x/api/admin/reports/print', { method: 'POST', body: JSON.stringify(b) }))

beforeEach(() => {
  perms = { email: 'manager@x', role: 'staff', permissions: ['Reports'], isOwner: false }
  load.mockReset()
  load.mockImplementation(async (_r: string, range: { from: string; to: string }) => ({ input: emptyInput(range), store }))
  send.mockReset()
})

describe('GET /api/admin/reports', () => {
  it('401 signed out, 403 without Reports, nothing loaded', async () => {
    perms = null
    expect((await get('report=sales&from=2026-12-01&to=2026-12-31')).status).toBe(401)
    perms = { email: 'k@x', role: 'staff', permissions: ['Kitchen', 'Refunds', 'Receipts'], isOwner: false }
    expect((await get('report=sales&from=2026-12-01&to=2026-12-31')).status).toBe(403)
    expect(load).not.toHaveBeenCalled()
  })

  it('200 for Reports staff and owners, with the doc, store header and who prepared it', async () => {
    const res = await get('report=pnl&from=2026-12-01&to=2026-12-31&bucket=week')
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.doc.title).toBe('Profit & Loss')
    expect(body.store).toEqual(store)
    expect(body.meta).toMatchObject({ from: '2026-12-01', to: '2026-12-31', rangeLabel: '1 Dec 2026 – 31 Dec 2026', preparedBy: 'manager@x' })
    expect(load).toHaveBeenCalledWith('pnl', { from: '2026-12-01', to: '2026-12-31' }, 'week')
    perms = { email: 'o@x', role: 'owner', permissions: [], isOwner: true }
    expect((await get('report=drivers&from=2026-12-01&to=2026-12-01')).status).toBe(200)
  })

  it('400 for unknown reports, bad or reversed dates, over-long ranges and multi-day Day End', async () => {
    for (const qs of [
      'report=nope&from=2026-12-01&to=2026-12-01',
      'report=sales&from=2026-12-31&to=2026-12-01',
      'report=sales&from=2026-02-30&to=2026-03-01',
      'report=sales&from=2020-01-01&to=2026-12-31',
      'report=day_end&from=2026-12-01&to=2026-12-02',
    ]) expect((await get(qs)).status, qs).toBe(400)
    expect(load).not.toHaveBeenCalled()
  })

  it('500 with the reason when loading fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    load.mockRejectedValue(new Error('Too much data for one report. Pick a shorter date range.'))
    const res = await get('report=sales&from=2026-12-01&to=2026-12-31')
    expect(res.status).toBe(500)
    expect((await res.json()).error).toMatch(/shorter date range/)
  })
})

describe('POST /api/admin/reports/print', () => {
  const body = { report: 'day_end', from: '2026-12-01', to: '2026-12-01' }
  it('401 / 403 before anything is printed', async () => {
    perms = null
    expect((await print(body)).status).toBe(401)
    perms = { email: 'k@x', role: 'staff', permissions: ['Fleet'], isOwner: false }
    expect((await print(body)).status).toBe(403)
    expect(send).not.toHaveBeenCalled()
  })
  it('sends the ticket; 502 when the printer is unreachable', async () => {
    send.mockResolvedValueOnce(undefined)
    expect((await print(body)).status).toBe(200)
    send.mockRejectedValueOnce(new Error('ECONNREFUSED'))
    const res = await print(body)
    expect(res.status).toBe(502)
    expect((await res.json()).error).toBe('Printer unreachable')
  })
})
