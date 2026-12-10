import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const owner = { email: 'o@x', role: 'owner' as const, permissions: [], isOwner: true }
vi.mock('@/lib/get-user-permissions', async (orig) => ({
  ...(await orig<typeof import('@/lib/get-user-permissions')>()),
  getUserPermissions: async () => owner,
}))

/** What the next marketing_settings read returns, and every update payload issued. */
let read: { data: unknown; error: unknown } | Error
const updates: unknown[] = []

function query() {
  const q: Record<string, unknown> = {}
  q.select = () => q
  q.eq = () => q
  q.maybeSingle = async () => { if (read instanceof Error) throw read; return read }
  q.update = (payload: unknown) => {
    updates.push(payload)
    return { eq: async () => ({ error: null }) }
  }
  return q
}
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: () => query() } }))

const revalidateTag = vi.fn()
vi.mock('next/cache', () => ({ revalidateTag: (...args: unknown[]) => revalidateTag(...args) }))

import { PATCH } from '@/app/api/admin/marketing/route'

const patch = (body: unknown) => PATCH(new NextRequest('http://x/api/admin/marketing', {
  method: 'PATCH', body: JSON.stringify(body),
}))

beforeEach(() => { updates.length = 0; revalidateTag.mockReset() })

describe('PATCH /api/admin/marketing', () => {
  it('500 and no update when the current settings read errors', async () => {
    read = { data: null, error: { message: 'connection reset' } }
    const res = await patch({ instagram_url: 'https://instagram.com/ct' })
    expect(res.status).toBe(500)
    expect(updates).toEqual([])
  })

  it('500 and no update when the read throws or the row is missing', async () => {
    read = new Error('network down')
    expect((await patch({ instagram_url: 'https://instagram.com/ct' })).status).toBe(500)
    read = { data: null, error: null }
    expect((await patch({ instagram_url: 'https://instagram.com/ct' })).status).toBe(500)
    expect(updates).toEqual([])
    expect(revalidateTag).not.toHaveBeenCalled()
  })

  it('keeps stored profiles in same_as when one social link changes', async () => {
    read = { data: { id: 1, facebook_url: 'https://facebook.com/ct', same_as: ['https://facebook.com/ct', 'https://www.tripadvisor.co.uk/ct'] }, error: null }
    expect((await patch({ instagram_url: 'https://instagram.com/ct' })).status).toBe(200)
    expect(updates[0]).toEqual({
      instagram_url: 'https://instagram.com/ct',
      same_as: ['https://facebook.com/ct', 'https://instagram.com/ct', 'https://www.tripadvisor.co.uk/ct'],
    })
    // The root layout caches marketing settings under this tag; a save must invalidate it.
    expect(revalidateTag).toHaveBeenCalledWith('marketing-settings', 'max')
  })
})
