import { NextResponse } from 'next/server'
import { getUserPermissions, hasPermission, type UserPermissions } from '@/lib/get-user-permissions'

/**
 * The one gate for every /api/admin/marketing/** route.
 * Owners always pass; other staff need the Marketing permission.
 */
export async function requireMarketing(): Promise<{ perms: UserPermissions } | { response: NextResponse }> {
  const perms = await getUserPermissions()
  if (!perms) return { response: NextResponse.json({ error: 'Sign in as staff' }, { status: 401 }) }
  if (!hasPermission(perms, 'Marketing')) return { response: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) }
  return { perms }
}
