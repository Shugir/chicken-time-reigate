import { NextResponse } from 'next/server'
import { requireMarketing } from '@/lib/marketing/require-marketing'
import { chatJson, DEEPINFRA_IMAGE_TIMEOUT_MS, isDeepInfraConfigured, resolveTextModel } from '@/lib/ai/deepinfra'
import { campaignPackPrompt, parseCampaignPack, parseCampaignPackInput } from '@/lib/marketing/campaigns'
import { loadFocusDeal, loadFocusMenuItem, loadMarketingFacts } from '@/lib/ai/marketing-context-server'

export const dynamic = 'force-dynamic'

const PACK_MAX_TOKENS = 2000
export const maxDuration = 60

/** Drafts a whole campaign (share card, image prompt, per-platform posts) from live facts. Saves nothing. */
export async function POST(req: Request) {
  const gate = await requireMarketing()
  if ('response' in gate) return gate.response

  const parsed = parseCampaignPackInput(await req.json().catch(() => null))
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })
  const input = parsed.value
  const model = resolveTextModel(input.textModel)
  if (!model) return NextResponse.json({ error: 'That text model is not allowed' }, { status: 400 })
  if (!isDeepInfraConfigured()) return NextResponse.json({ error: 'AI Assistant is not set up yet.', configured: false }, { status: 503 })

  const [facts, focus] = await Promise.all([
    loadMarketingFacts(),
    input.dealId ? loadFocusDeal(input.dealId) : input.menuItemId ? loadFocusMenuItem(input.menuItemId) : Promise.resolve(null),
  ])
  if ((input.dealId || input.menuItemId) && !focus) {
    return NextResponse.json({ error: 'That item is not live on the menu right now.' }, { status: 404 })
  }

  const { system, user } = campaignPackPrompt(facts, input, focus)
  const ai = await chatJson(system, user, PACK_MAX_TOKENS, model, DEEPINFRA_IMAGE_TIMEOUT_MS)
  if (!ai.ok) return NextResponse.json({ error: ai.error }, { status: ai.status })
  const pack = parseCampaignPack(ai.data, input.platforms, focus?.name ?? 'New Chicken Time campaign')
  if (!pack) return NextResponse.json({ error: 'The AI reply could not be read. Try again.' }, { status: 502 })
  return NextResponse.json(pack, { headers: { 'Cache-Control': 'no-store' } })
}
