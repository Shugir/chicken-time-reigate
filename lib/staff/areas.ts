// The staff areas a signed-in person may open, for the buttons on My Account.
import { opsAccess } from '@/lib/ops/access'
import type { UserPermissions } from '@/lib/get-user-permissions'

export interface StaffArea {
  key: 'admin' | 'kitchen' | 'driver'
  label: string
  href: string
}

/** Permissions that open no admin page by themselves. Every other one does. */
const NO_ADMIN_PAGE = ['Kitchen', 'Driver', 'DispatchController', 'OrdersDispatch']

const OPS_LABEL = { kitchen: 'Kitchen', dispatch: 'Dispatch' }

export function staffAreas(perms: Pick<UserPermissions, 'permissions' | 'isOwner'> | null): StaffArea[] {
  if (!perms) return []
  const areas: StaffArea[] = []
  if (perms.isOwner || perms.permissions.some((p) => !NO_ADMIN_PAGE.includes(p))) {
    areas.push({ key: 'admin', label: 'Admin', href: '/admin/redirect' })
  }
  const ops = opsAccess(perms)
  if (ops.status === 200) areas.push({ key: 'kitchen', label: ops.views.map((v) => OPS_LABEL[v]).join(' & '), href: '/ops' })
  // Only when ticked: an owner holds every permission, but the board needs a driver profile too.
  if (perms.permissions.includes('Driver')) {
    areas.push({ key: 'driver', label: 'Driver', href: '/driver/dashboard' })
  }
  return areas
}
