import { NextRequest, NextResponse } from 'next/server'
import { requireMarketing } from '@/lib/marketing/require-marketing'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { STARTER_FAQS, faqsToInsert } from '@/lib/marketing/faqs'
import { listFaqs } from '@/lib/marketing/faqs-server'
import { getMarketingSettingsStrict } from '@/lib/marketing-settings-server'

export const dynamic = 'force-dynamic'

/**
 * Inserts defaults without touching existing FAQs: questions already present
 * are skipped.
 *   { source: 'starter' } (default): five Reigate takeaway drafts, unpublished.
 *   { source: 'legacy' }: the older marketing_settings.faq list, published as it was.
 */
export async function POST(request: NextRequest) {
  const gate = await requireMarketing()
  if ('response' in gate) return gate.response

  const body = await request.json().catch(() => ({}))
  const source = (body as { source?: unknown })?.source ?? 'starter'
  if (source !== 'starter' && source !== 'legacy') return NextResponse.json({ error: 'Unknown source' }, { status: 400 })

  const current = await listFaqs()
  if (!current.ok) return NextResponse.json({ error: current.error }, { status: 500 })

  let candidates = STARTER_FAQS
  if (source === 'legacy') {
    const settings = await getMarketingSettingsStrict()
    if (!settings.ok) return NextResponse.json({ error: settings.error }, { status: 500 })
    candidates = settings.data.faq
  }

  const rows = faqsToInsert(candidates, current.data, source === 'legacy')
  if (rows.length > 0) {
    const { error } = await supabaseAdmin.from('marketing_faqs').insert(rows)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  }

  const list = await listFaqs()
  return NextResponse.json({ added: rows.length, faqs: list.ok ? list.data : [] })
}
