import { NextResponse } from 'next/server'
import { requireMarketing } from '@/lib/marketing/require-marketing'
import { chatJson, isDeepInfraConfigured } from '@/lib/ai/deepinfra'
import { parseSeoDraft, parseSeoDraftInput, seoDraftPrompt } from '@/lib/ai/marketing-prompts'
import { loadMarketingFacts } from '@/lib/ai/marketing-context-server'

export const dynamic = 'force-dynamic'

/** Drafts meta tags, FAQs or the GEO summary for staff review. Never writes to the database. */
export async function POST(req: Request) {
  const gate = await requireMarketing()
  if ('response' in gate) return gate.response

  const parsed = parseSeoDraftInput(await req.json().catch(() => null))
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })
  if (!isDeepInfraConfigured()) return NextResponse.json({ error: 'AI Assistant is not set up yet.', configured: false }, { status: 503 })

  const { system, user } = seoDraftPrompt(await loadMarketingFacts(), parsed.mode)
  const ai = await chatJson(system, user)
  if (!ai.ok) return NextResponse.json({ error: ai.error }, { status: ai.status })
  const draft = parseSeoDraft(ai.data, parsed.mode)
  if (!draft) return NextResponse.json({ error: 'The AI reply could not be read. Try again.' }, { status: 502 })
  return NextResponse.json(draft, { headers: { 'Cache-Control': 'no-store' } })
}
