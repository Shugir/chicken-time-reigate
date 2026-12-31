import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const { mockGetUserPermissions, mockUpdate } = vi.hoisted(() => ({
  mockGetUserPermissions: vi.fn(),
  mockUpdate: vi.fn(),
}))

vi.mock('@/lib/get-user-permissions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/get-user-permissions')>()),
  getUserPermissions: mockGetUserPermissions,
}))

vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from: vi.fn(() => {
      const chain: Record<string, unknown> = {}
      chain.update = mockUpdate.mockImplementation(() => chain)
      chain.eq = vi.fn(() => chain)
      chain.select = vi.fn(() => chain)
      chain.single = vi.fn(async () => ({ data: { id: 1 }, error: null }))
      return chain
    }),
  },
}))

import { PATCH } from './route'

const patchReq = (body: unknown) =>
  new NextRequest('http://localhost/api/admin/store-settings', { method: 'PATCH', body: JSON.stringify(body) })

beforeEach(() => {
  mockUpdate.mockReset()
  mockGetUserPermissions.mockResolvedValue({
    email: 'owner@newchickentime.com', role: 'staff', permissions: ['StoreSettings'], isOwner: false,
  })
})

describe('PATCH /api/admin/store-settings VAT validation', () => {
  it('saves a valid VAT patch', async () => {
    const res = await PATCH(patchReq({ show_vat: true, vat_rate: 12.5 }))
    expect(res.status).toBe(200)
    expect(mockUpdate).toHaveBeenCalledWith({ show_vat: true, vat_rate: 12.5 })
  })

  it('rejects a string vat_rate', async () => {
    const res = await PATCH(patchReq({ vat_rate: '20' }))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'Invalid VAT setting' })
    expect(mockUpdate).not.toHaveBeenCalled()
  })

  it('rejects a rate above 100', async () => {
    const res = await PATCH(patchReq({ vat_rate: 150 }))
    expect(res.status).toBe(400)
    expect(mockUpdate).not.toHaveBeenCalled()
  })

  it('rejects a non-boolean show_vat', async () => {
    const res = await PATCH(patchReq({ show_vat: 'yes' }))
    expect(res.status).toBe(400)
    expect(mockUpdate).not.toHaveBeenCalled()
  })

  it('rejects a null body', async () => {
    const res = await PATCH(patchReq(null))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'Invalid body' })
    expect(mockUpdate).not.toHaveBeenCalled()
  })

  it('rejects invalid JSON', async () => {
    const res = await PATCH(new NextRequest('http://localhost/api/admin/store-settings', { method: 'PATCH', body: '{not json' }))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'Invalid body' })
    expect(mockUpdate).not.toHaveBeenCalled()
  })

  it('passes other settings through unchanged', async () => {
    const res = await PATCH(patchReq({ prep_time_minutes: 25 }))
    expect(res.status).toBe(200)
    expect(mockUpdate).toHaveBeenCalledWith({ prep_time_minutes: 25 })
  })
})

describe('PATCH /api/admin/store-settings field allow-list', () => {
  it('rejects a column the settings page never edits', async () => {
    const res = await PATCH(patchReq({ id: 2 }))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'Unknown setting: id' })
    expect(mockUpdate).not.toHaveBeenCalled()
  })

  it('rejects a mix of known and unknown settings without saving any', async () => {
    const res = await PATCH(patchReq({ is_open: false, secret_column: 'x' }))
    expect(res.status).toBe(400)
    expect(mockUpdate).not.toHaveBeenCalled()
  })

  it('rejects an empty patch', async () => {
    const res = await PATCH(patchReq({}))
    expect(res.status).toBe(400)
    expect(mockUpdate).not.toHaveBeenCalled()
  })

  it.each([
    [{ is_accepting_orders: true, is_open: true }],
    [{ contact_email: 'a@b.co' }], [{ contact_phone: null }], [{ store_address: 'High St' }],
    [{ email_sender_name: 'New Chicken Time' }], [{ email_sender_address: 'orders@x.co' }],
    [{ business_hours: {} }], [{ holidays: [] }], [{ logo_url: 'https://x/logo.png' }],
  ])('saves settings-page field %j', async (body) => {
    const res = await PATCH(patchReq(body))
    expect(res.status).toBe(200)
    expect(mockUpdate).toHaveBeenCalledWith(body)
  })
})

describe('PATCH /api/admin/store-settings opening hours', () => {
  const late = { enabled: true, open: '11:00', close: '01:00' }

  it('saves a day that closes after midnight', async () => {
    const body = { business_hours: { friday: late, saturday: { ...late, close: '00:00' } } }
    const res = await PATCH(patchReq(body))
    expect(res.status).toBe(200)
    expect(mockUpdate).toHaveBeenCalledWith(body)
  })

  it('rejects an open day that opens and closes at the same time', async () => {
    const res = await PATCH(patchReq({ business_hours: { monday: { enabled: true, open: '11:00', close: '11:00' } } }))
    expect(res.status).toBe(400)
    expect(mockUpdate).not.toHaveBeenCalled()
  })
})

describe('PATCH /api/admin/store-settings maintenance mode', () => {
  it('saves the three maintenance fields together', async () => {
    const body = { maintenance_mode: true, maintenance_message: 'Back soon', maintenance_eta: '6pm' }
    const res = await PATCH(patchReq(body))
    expect(res.status).toBe(200)
    expect(mockUpdate).toHaveBeenCalledWith(body)
  })

  it('trims the copy and turns a blank message into null', async () => {
    const res = await PATCH(patchReq({ maintenance_message: '   ', maintenance_eta: '  Back at 6  ' }))
    expect(res.status).toBe(200)
    expect(mockUpdate).toHaveBeenCalledWith({ maintenance_message: null, maintenance_eta: 'Back at 6' })
  })

  it('leaves the other settings alone when only the mode changes', async () => {
    const res = await PATCH(patchReq({ maintenance_mode: false }))
    expect(res.status).toBe(200)
    expect(mockUpdate).toHaveBeenCalledWith({ maintenance_mode: false })
  })

  it('rejects a non-boolean mode', async () => {
    const res = await PATCH(patchReq({ maintenance_mode: 'yes' }))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'Invalid maintenance setting' })
    expect(mockUpdate).not.toHaveBeenCalled()
  })

  it('rejects an over-long message without saving anything', async () => {
    const res = await PATCH(patchReq({ maintenance_mode: true, maintenance_message: 'x'.repeat(401) }))
    expect(res.status).toBe(400)
    expect(mockUpdate).not.toHaveBeenCalled()
  })

  it('rejects an over-long ETA', async () => {
    const res = await PATCH(patchReq({ maintenance_eta: 'x'.repeat(61) }))
    expect(res.status).toBe(400)
    expect(mockUpdate).not.toHaveBeenCalled()
  })

  it('still refuses someone without the StoreSettings permission', async () => {
    mockGetUserPermissions.mockResolvedValue({ email: 'x@y.z', role: 'staff', permissions: [], isOwner: false })
    const res = await PATCH(patchReq({ maintenance_mode: true }))
    expect(res.status).toBe(403)
    expect(mockUpdate).not.toHaveBeenCalled()
  })

  it('refuses a signed-out caller', async () => {
    mockGetUserPermissions.mockResolvedValue(null)
    const res = await PATCH(patchReq({ maintenance_mode: true }))
    expect(res.status).toBe(403)
  })
})

describe('PATCH /api/admin/store-settings vat_number', () => {
  it('saves a trimmed number, and blank as null', async () => {
    expect((await PATCH(patchReq({ vat_number: '  GB  123 456 789 ' }))).status).toBe(200)
    expect(mockUpdate).toHaveBeenCalledWith({ vat_number: 'GB 123 456 789' })
    mockUpdate.mockClear()
    expect((await PATCH(patchReq({ vat_number: '   ' }))).status).toBe(200)
    expect(mockUpdate).toHaveBeenCalledWith({ vat_number: null })
  })
  it('rejects a non-string or over-long number', async () => {
    expect((await PATCH(patchReq({ vat_number: 123 }))).status).toBe(400)
    expect((await PATCH(patchReq({ vat_number: 'X'.repeat(21) }))).status).toBe(400)
    expect(mockUpdate).not.toHaveBeenCalled()
  })
})

describe('PATCH /api/admin/store-settings order_mode', () => {
  it.each([
    ['both', true], ['delivery_only', true], ['collection_only', true], ['disabled', false],
  ])('saves %s and keeps the on/off flag in step', async (order_mode, is_accepting_orders) => {
    // A contradicting flag in the same request loses to the mode.
    const res = await PATCH(patchReq({ order_mode, is_accepting_orders: !is_accepting_orders }))
    expect(res.status).toBe(200)
    expect(mockUpdate).toHaveBeenCalledWith({ order_mode, is_accepting_orders })
  })

  it.each(['pickup_only', '', null, true])('rejects %j', async (order_mode) => {
    const res = await PATCH(patchReq({ order_mode }))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'Invalid order mode' })
    expect(mockUpdate).not.toHaveBeenCalled()
  })

  it('refuses staff without the StoreSettings permission', async () => {
    mockGetUserPermissions.mockResolvedValue({ email: 'x@y.z', role: 'staff', permissions: [], isOwner: false })
    expect((await PATCH(patchReq({ order_mode: 'both' }))).status).toBe(403)
    expect(mockUpdate).not.toHaveBeenCalled()
  })
})
