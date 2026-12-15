import { NextResponse } from 'next/server'
import { requireMarketing } from '@/lib/marketing/require-marketing'
import { parseCampaignWrite } from '@/lib/marketing/campaigns'
import { deleteCampaign, updateCampaign } from '@/lib/marketing/campaigns-server'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

export async function PATCH(req: Request, { params }: Ctx) {
  const gate = await requireMarketing()
  if ('response' in gate) return gate.response

  const { id } = await params
  const parsed = parseCampaignWrite(await req.json().catch(() => null), true)
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })
  const res = await updateCampaign(id, parsed.value)
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status })
  return NextResponse.json({ campaign: res.data })
}

export async function DELETE(_req: Request, { params }: Ctx) {
  const gate = await requireMarketing()
  if ('response' in gate) return gate.response

  const { id } = await params
  const res = await deleteCampaign(id)
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status })
  return NextResponse.json({ ok: true })
}
