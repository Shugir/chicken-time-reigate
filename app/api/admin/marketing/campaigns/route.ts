import { NextResponse } from 'next/server'
import { requireMarketing } from '@/lib/marketing/require-marketing'
import { parseCampaignWrite, type CampaignWrite } from '@/lib/marketing/campaigns'
import { createCampaign, listCampaigns } from '@/lib/marketing/campaigns-server'

export const dynamic = 'force-dynamic'

/** Saved campaigns, newest first. */
export async function GET() {
  const gate = await requireMarketing()
  if ('response' in gate) return gate.response

  const res = await listCampaigns()
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status })
  return NextResponse.json({ campaigns: res.data }, { headers: { 'Cache-Control': 'no-store' } })
}

/** Saves a campaign under a fresh /c/<slug>. The target must be on the allow-list. */
export async function POST(req: Request) {
  const gate = await requireMarketing()
  if ('response' in gate) return gate.response

  const parsed = parseCampaignWrite(await req.json().catch(() => null), false)
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })
  const res = await createCampaign(parsed.value as CampaignWrite)
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status })
  return NextResponse.json({ campaign: res.data }, { status: 201 })
}
