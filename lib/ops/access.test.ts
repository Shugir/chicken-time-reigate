import { describe, it, expect, vi } from 'vitest'
import { isValidElement, type ReactElement } from 'react'
import { initialOpsView, opsAccess } from './access'

type Perms = { email: string; role: 'owner' | 'staff'; permissions: string[]; isOwner: boolean } | null
let perms: Perms = null
vi.mock('@/lib/get-user-permissions', async (orig) => ({
  ...(await orig<typeof import('@/lib/get-user-permissions')>()),
  getUserPermissions: async () => perms,
}))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: {} }))

import OpsLayout from '@/app/ops/layout'
import AccessDenied from '@/components/admin/access-denied'
import PermissionsProvider from '@/components/admin/permissions-provider'

const staff = (permissions: string[]): NonNullable<Perms> => ({ email: 's@x', role: 'staff', permissions, isOwner: false })

describe('opsAccess', () => {
  it('401 when not signed in as staff', () => {
    expect(opsAccess(null)).toEqual({ status: 401 })
  })
  it('403 without Kitchen or Fleet (a driver, a marketer)', () => {
    expect(opsAccess(staff(['Driver', 'Marketing']))).toEqual({ status: 403 })
  })
  it('200 with only the boards the staff member already had', () => {
    expect(opsAccess(staff(['Kitchen']))).toEqual({ status: 200, views: ['kitchen'] })
    expect(opsAccess(staff(['Fleet']))).toEqual({ status: 200, views: ['dispatch'] })
    expect(opsAccess(staff(['Kitchen', 'Fleet']))).toEqual({ status: 200, views: ['kitchen', 'dispatch'] })
    expect(opsAccess({ permissions: [], isOwner: true })).toEqual({ status: 200, views: ['kitchen', 'dispatch'] })
  })
})

describe('initialOpsView', () => {
  it('opens the requested board only when allowed', () => {
    expect(initialOpsView(['kitchen', 'dispatch'], 'dispatch')).toBe('dispatch')
    expect(initialOpsView(['kitchen'], 'dispatch')).toBe('kitchen')
    expect(initialOpsView(['dispatch'], undefined)).toBe('dispatch')
    expect(initialOpsView(['kitchen', 'dispatch'], ['dispatch', 'kitchen'])).toBe('dispatch')
  })
})

describe('app/ops/layout.tsx', () => {
  const render = async () => {
    const el = await OpsLayout({ children: 'board' })
    if (!isValidElement(el)) throw new Error('not an element')
    return el as ReactElement<{ back?: string | null; app?: string; children?: unknown }>
  }

  it('401: signed-out visitor gets Access Denied pointing at sign-in, board never mounts', async () => {
    perms = null
    const el = await render()
    expect(el.type).toBe(AccessDenied)
    expect(el.props).toMatchObject({ back: null, app: '/ops' })
  })

  it('403: staff without Kitchen or Fleet gets Access Denied', async () => {
    perms = staff(['Driver'])
    const el = await render()
    expect(el.type).toBe(AccessDenied)
    expect(el.props.children).toBeUndefined()
    expect(el.props).toMatchObject({ back: null, app: '/ops' })
  })

  it('200: Kitchen staff and owners get the board inside the permissions provider', async () => {
    perms = staff(['Kitchen'])
    let el = await render()
    expect(el.type).toBe(PermissionsProvider)
    expect(el.props.children).toBe('board')
    perms = { email: 'o@x', role: 'owner', permissions: [], isOwner: true }
    el = await render()
    expect(el.type).toBe(PermissionsProvider)
  })
})
