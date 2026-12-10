import { NextRequest, NextResponse } from 'next/server'
import { requireMarketing } from '@/lib/marketing/require-marketing'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { validateFaqInput } from '@/lib/marketing/faqs'
import { FAQ_COLUMNS, listFaqs } from '@/lib/marketing/faqs-server'

export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

type Ctx = { params: Promise<{ id: string }> }

/** Edits the question, answer or published flag of one FAQ. Returns the full list. */
export async function PATCH(request: NextRequest, ctx: Ctx) {
  const gate = await requireMarketing()
  if ('response' in gate) return gate.response

  const { id } = await ctx.params
  if (!UUID.test(id)) return NextResponse.json({ error: 'FAQ not found' }, { status: 404 })

  const validated = validateFaqInput(await request.json().catch(() => null), true)
  if (!validated.ok) return NextResponse.json({ error: validated.error }, { status: 400 })

  const { data, error } = await supabaseAdmin.from('marketing_faqs').update(validated.patch).eq('id', id).select(FAQ_COLUMNS)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!data || data.length === 0) return NextResponse.json({ error: 'FAQ not found' }, { status: 404 })

  const list = await listFaqs()
  return NextResponse.json(list.ok ? list.data : [])
}

/** Deletes one FAQ. Returns the full list. */
export async function DELETE(_request: NextRequest, ctx: Ctx) {
  const gate = await requireMarketing()
  if ('response' in gate) return gate.response

  const { id } = await ctx.params
  if (!UUID.test(id)) return NextResponse.json({ error: 'FAQ not found' }, { status: 404 })

  const { data, error } = await supabaseAdmin.from('marketing_faqs').delete().eq('id', id).select('id')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!data || data.length === 0) return NextResponse.json({ error: 'FAQ not found' }, { status: 404 })

  const list = await listFaqs()
  return NextResponse.json(list.ok ? list.data : [])
}
