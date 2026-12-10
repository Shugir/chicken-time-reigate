import { NextRequest, NextResponse } from 'next/server'
import { revalidateTag } from 'next/cache'
import { requireMarketing } from '@/lib/marketing/require-marketing'
import { getMarketingSettings, getMarketingSettingsStrict, updateMarketingSettings } from '@/lib/marketing-settings-server'
import { syncSameAs, validateMarketingPatch } from '@/lib/marketing-settings'

export const dynamic = 'force-dynamic'

/** Reads the marketing row for the admin forms. Gated on the Marketing permission. */
export async function GET() {
  const gate = await requireMarketing()
  if ('response' in gate) return gate.response

  const settings = await getMarketingSettings()
  return NextResponse.json(settings)
}

export async function PATCH(request: NextRequest) {
  const gate = await requireMarketing()
  if ('response' in gate) return gate.response

  const body = await request.json().catch(() => null)
  const validated = validateMarketingPatch(body)
  if (!validated.ok) {
    return NextResponse.json({ error: validated.error }, { status: 400 })
  }

  // Social columns and same_as describe the same profiles; keep them in step. Strict read:
  // syncing against fallback defaults would silently wipe the stored profiles.
  const current = await getMarketingSettingsStrict()
  if (!current.ok) {
    console.error('Marketing settings read failed before save', current.error)
    return NextResponse.json({ error: 'Could not load current settings; nothing was saved' }, { status: 500 })
  }
  const result = await updateMarketingSettings(syncSameAs(validated.patch, current.data))
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 500 })

  // Root metadata caches these settings for 5 minutes. Mark them stale now: the next visit
  // is served once more from cache while it refreshes, after that the save is live.
  revalidateTag('marketing-settings', 'max')

  const settings = await getMarketingSettings()
  return NextResponse.json(settings)
}
