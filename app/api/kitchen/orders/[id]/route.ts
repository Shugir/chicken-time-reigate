import { NextRequest, NextResponse } from 'next/server'
import { getUserPermissions, hasPermission } from '@/lib/get-user-permissions'
import { updateFromKitchen } from '@/lib/orders/transitions'

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const perms = await getUserPermissions()
  if (!perms || !hasPermission(perms, 'Kitchen')) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const { id } = await params
  return updateFromKitchen(id, await request.json())
}
