import { NextResponse } from 'next/server'
import { getUserPermissions, hasPermission } from '@/lib/get-user-permissions'

/**
 * Gate for the kitchen screen's API routes. Returns the response to send when the caller
 * may not proceed, or null when they hold the Kitchen permission (owners always do).
 */
export async function requireKitchen(): Promise<NextResponse | null> {
  const perms = await getUserPermissions()
  if (!perms) return NextResponse.json({ error: 'Sign in as staff' }, { status: 401 })
  if (!hasPermission(perms, 'Kitchen')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  return null
}
