// Who may register a device for which staff alert. Pure: the route supplies the
// signed-in staff member (getUserPermissions) and, for drivers, their drivers row.

import { opsAccess } from '@/lib/ops/access'
import type { PushRole } from './push-subscription'

export interface PushStaffPerms {
  userId?: string
  permissions: readonly string[]
  isOwner: boolean
}

export type StaffPushAccess = { status: 401 } | { status: 403 } | { status: 200; userId: string }

/**
 * admin: owners, or staff who run the shop floor from admin (Dashboard or Fleet).
 * kitchen: anyone allowed into /ops (Kitchen or Fleet), the same rule as the app itself.
 * driver: the Driver permission; the route also requires an active drivers row.
 */
export function staffPushAccess(perms: PushStaffPerms | null, role: Exclude<PushRole, 'customer'>): StaffPushAccess {
  if (!perms?.userId) return { status: 401 }
  const has = (p: string) => perms.isOwner || perms.permissions.includes(p)
  const ok =
    role === 'admin' ? has('Dashboard') || has('Fleet')
    : role === 'kitchen' ? opsAccess(perms).status === 200
    : has('Driver')
  return ok ? { status: 200, userId: perms.userId } : { status: 403 }
}
