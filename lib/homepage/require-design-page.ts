import { NextResponse } from 'next/server'
import { getUserPermissions, hasPermission, type UserPermissions } from '@/lib/get-user-permissions'
import { DESIGN_PAGE_PERMISSION } from '@/lib/staff/promote'

/** The one gate for every /api/admin/homepage route. */
export async function requireDesignPage(): Promise<{ perms: UserPermissions } | { response: NextResponse }> {
  const perms = await getUserPermissions()
  if (!perms) return { response: NextResponse.json({ error: 'Sign in as staff' }, { status: 401 }) }
  if (!hasPermission(perms, DESIGN_PAGE_PERMISSION)) return { response: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) }
  return { perms }
}
