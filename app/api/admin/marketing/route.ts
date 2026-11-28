import { NextRequest, NextResponse } from 'next/server'
import { getUserPermissions, hasPermission } from '@/lib/get-user-permissions'
import { getMarketingSettings, updateMarketingSettings } from '@/lib/marketing-settings-server'
import { validateMarketingPatch } from '@/lib/marketing-settings'

export const dynamic = 'force-dynamic'

/** Reads the marketing row for the admin form. Permission-gated like the rest of /admin. */
export async function GET() {
  const perms = await getUserPermissions()
  if (!perms || !hasPermission(perms, 'StoreSettings')) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const settings = await getMarketingSettings()
  return NextResponse.json(settings)
}

export async function PATCH(request: NextRequest) {
  const perms = await getUserPermissions()
  if (!perms || !hasPermission(perms, 'StoreSettings')) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const body = await request.json().catch(() => null)
  const validated = validateMarketingPatch(body)
  if (!validated.ok) {
    return NextResponse.json({ error: validated.error }, { status: 400 })
  }

  const result = await updateMarketingSettings(validated.patch)
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 500 })

  const settings = await getMarketingSettings()
  return NextResponse.json(settings)
}
