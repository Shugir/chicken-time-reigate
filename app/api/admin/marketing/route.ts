import { NextRequest, NextResponse } from 'next/server'
import { requireMarketing } from '@/lib/marketing/require-marketing'
import { getMarketingSettings, updateMarketingSettings } from '@/lib/marketing-settings-server'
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

  // Social columns and same_as describe the same profiles; keep them in step.
  const current = await getMarketingSettings()
  const result = await updateMarketingSettings(syncSameAs(validated.patch, current))
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 500 })

  const settings = await getMarketingSettings()
  return NextResponse.json(settings)
}
