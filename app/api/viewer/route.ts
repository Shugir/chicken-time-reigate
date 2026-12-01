import { NextResponse } from 'next/server'
import { getUserPermissions } from '@/lib/get-user-permissions'

export const dynamic = 'force-dynamic'

/**
 * Who is looking? Used by the storefront maintenance banner, which has to stay off for
 * customers even while maintenance is on.
 *
 * Deliberately returns nothing but a boolean: the banner only needs to know whether the
 * viewer is staff, and this is a public endpoint.
 */
export async function GET() {
  const perms = await getUserPermissions()
  return NextResponse.json({ staff: perms !== null }, { headers: { 'Cache-Control': 'no-store' } })
}
