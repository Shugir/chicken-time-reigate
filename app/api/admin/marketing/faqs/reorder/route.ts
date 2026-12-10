import { NextRequest, NextResponse } from 'next/server'
import { requireMarketing } from '@/lib/marketing/require-marketing'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { validateReorder } from '@/lib/marketing/faqs'
import { listFaqs } from '@/lib/marketing/faqs-server'

export const dynamic = 'force-dynamic'

/** Body `{ ids: [...] }` naming every FAQ once, in the new order. Returns the full list. */
export async function POST(request: NextRequest) {
  const gate = await requireMarketing()
  if ('response' in gate) return gate.response

  const current = await listFaqs()
  if (!current.ok) return NextResponse.json({ error: current.error }, { status: 500 })

  const validated = validateReorder(await request.json().catch(() => null), current.data.map((f) => f.id))
  if (!validated.ok) return NextResponse.json({ error: validated.error }, { status: 409 })

  // ponytail: one UPDATE per row; fine for a handful of FAQs, batch via an RPC if lists grow large.
  const results = await Promise.all(
    validated.ids.map((id, sort_order) => supabaseAdmin.from('marketing_faqs').update({ sort_order }).eq('id', id)),
  )
  const failed = results.find((r) => r.error)
  if (failed?.error) return NextResponse.json({ error: failed.error.message }, { status: 500 })

  const list = await listFaqs()
  return NextResponse.json(list.ok ? list.data : [])
}
