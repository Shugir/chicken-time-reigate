import { NextRequest, NextResponse } from 'next/server'
import { requireMarketing } from '@/lib/marketing/require-marketing'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { validateFaqInput } from '@/lib/marketing/faqs'
import { listFaqs } from '@/lib/marketing/faqs-server'

export const dynamic = 'force-dynamic'

/** Every FAQ, published or not, in display order. */
export async function GET() {
  const gate = await requireMarketing()
  if ('response' in gate) return gate.response

  const result = await listFaqs()
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 500 })
  return NextResponse.json(result.data)
}

/** Adds one FAQ at the end of the list. Returns the full list. */
export async function POST(request: NextRequest) {
  const gate = await requireMarketing()
  if ('response' in gate) return gate.response

  const validated = validateFaqInput(await request.json().catch(() => null), false)
  if (!validated.ok) return NextResponse.json({ error: validated.error }, { status: 400 })

  const current = await listFaqs()
  if (!current.ok) return NextResponse.json({ error: current.error }, { status: 500 })
  const sort_order = current.data.reduce((max, f) => Math.max(max, f.sort_order), -1) + 1

  const { error } = await supabaseAdmin.from('marketing_faqs').insert({ ...validated.patch, sort_order })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const list = await listFaqs()
  return NextResponse.json(list.ok ? list.data : [], { status: 201 })
}
