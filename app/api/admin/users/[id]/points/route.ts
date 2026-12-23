import { NextRequest, NextResponse } from 'next/server'
import { adjustPoints } from '@/lib/loyalty/adjust-points'
import { getUserPermissions, hasPermission } from '@/lib/get-user-permissions'

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  // Adjusting a balance is reachable from both the loyalty screen and the
  // users screen, so either permission may mint or burn points.
  const perms = await getUserPermissions()
  if (!perms || !(hasPermission(perms, 'Loyalty') || hasPermission(perms, 'UserControl'))) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const { id: userId } = await params
  const { delta, note } = await request.json()

  const result = await adjustPoints(userId, delta, note)
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status })
  return NextResponse.json({ ok: true, balance: result.balance, applied: result.applied })
}
