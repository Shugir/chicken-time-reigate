import { describe, it, expect, vi } from 'vitest'

type Perms = { email: string; role: 'owner' | 'staff'; permissions: string[]; isOwner: boolean } | null
let perms: Perms

vi.mock('@/lib/get-user-permissions', async (orig) => ({
  ...(await orig<typeof import('@/lib/get-user-permissions')>()),
  getUserPermissions: async () => perms,
}))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: {} }))

import { requireMarketing } from './require-marketing'

async function status() {
  const gate = await requireMarketing()
  return 'response' in gate ? gate.response.status : 200
}

describe('requireMarketing', () => {
  it('401 when not signed in as staff', async () => {
    perms = null
    expect(await status()).toBe(401)
  })
  it('403 for staff with only StoreSettings', async () => {
    perms = { email: 's@x', role: 'staff', permissions: ['StoreSettings'], isOwner: false }
    expect(await status()).toBe(403)
  })
  it('passes staff with Marketing and returns their perms', async () => {
    perms = { email: 'm@x', role: 'staff', permissions: ['Marketing'], isOwner: false }
    const gate = await requireMarketing()
    expect('perms' in gate && gate.perms.email).toBe('m@x')
  })
  it('passes owners without an explicit Marketing permission', async () => {
    perms = { email: 'o@x', role: 'owner', permissions: [], isOwner: true }
    expect(await status()).toBe(200)
  })
})
