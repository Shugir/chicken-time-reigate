import { NextResponse } from 'next/server'
import { requireMarketing } from '@/lib/marketing/require-marketing'
import { chatJson, isDeepInfraConfigured } from '@/lib/ai/deepinfra'
import { parseSocialPost, parseSocialPostInput, socialPostPrompt } from '@/lib/ai/marketing-prompts'
import { loadFocusDeal, loadFocusMenuItem, loadMarketingFacts } from '@/lib/ai/marketing-context-server'

export const dynamic = 'force-dynamic'

/** Drafts a platform-specific social post from live deal and menu data. Saves nothing. */
export async function POST(req: Request) {
  const gate = await requireMarketing()
  if ('response' in gate) return gate.response

  const parsed = parseSocialPostInput(await req.json().catch(() => null))
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })
  if (!isDeepInfraConfigured()) return NextResponse.json({ error: 'AI Assistant is not set up yet.', configured: false }, { status: 503 })

  const { input } = parsed
  const [facts, focus] = await Promise.all([
    loadMarketingFacts(),
    input.dealId ? loadFocusDeal(input.dealId) : input.menuItemId ? loadFocusMenuItem(input.menuItemId) : Promise.resolve(null),
  ])
  if ((input.dealId || input.menuItemId) && !focus) {
    return NextResponse.json({ error: 'That item is not live on the menu right now.' }, { status: 404 })
  }

  const { system, user } = socialPostPrompt(facts, input, focus)
  const ai = await chatJson(system, user)
  if (!ai.ok) return NextResponse.json({ error: ai.error }, { status: ai.status })
  const post = parseSocialPost(ai.data, input.platform)
  if (!post) return NextResponse.json({ error: 'The AI reply could not be read. Try again.' }, { status: 502 })
  return NextResponse.json(post, { headers: { 'Cache-Control': 'no-store' } })
}
