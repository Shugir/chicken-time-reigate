import { NextRequest, NextResponse } from 'next/server'
import { getUserPermissions, hasPermission } from '@/lib/get-user-permissions'
import { rejectOrder } from '@/lib/orders/transitions'

export const dynamic = 'force-dynamic'

/** Reject an order awaiting the shop. The transition itself is shared: lib/orders/transitions.ts. */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const perms = await getUserPermissions()
  if (!perms || !hasPermission(perms, 'Kitchen')) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const { id } = await params
  return rejectOrder(id, await request.json().catch(() => null))
}
