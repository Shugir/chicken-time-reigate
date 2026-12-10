import { NextResponse } from 'next/server'
import { getUserPermissions, hasPermission, type UserPermissions } from '@/lib/get-user-permissions'

/**
 * The one gate for every /api/admin/reports/** and /api/admin/expenses/** route.
 * Owners always pass; other staff need the Reports permission.
 */
export async function requireReports(): Promise<{ perms: UserPermissions } | { response: NextResponse }> {
  const perms = await getUserPermissions()
  if (!perms) return { response: NextResponse.json({ error: 'Sign in as staff' }, { status: 401 }) }
  if (!hasPermission(perms, 'Reports')) return { response: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) }
  return { perms }
}
