import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { requireReports } from '@/lib/reports/require-reports'
import { TEMPLATE_COLS, parseTemplate } from '@/lib/reports/builder'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const notFound = () => NextResponse.json({ error: 'Template not found.' }, { status: 404 })

/** PATCH { name, description, config } replaces the template. */
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const gate = await requireReports()
  if ('response' in gate) return gate.response
  const { id } = await params
  if (!UUID.test(id)) return notFound()

  const parsed = parseTemplate(await request.json().catch(() => null))
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })
  const { name, description, config } = parsed.value

  const { data, error } = await supabaseAdmin.from('saved_report_templates')
    .update({ name, description, config_json: config }).eq('id', id).select(TEMPLATE_COLS).maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!data) return notFound()
  return NextResponse.json({ template: data })
}

export async function DELETE(_request: NextRequest, { params }: Ctx) {
  const gate = await requireReports()
  if ('response' in gate) return gate.response
  const { id } = await params
  if (!UUID.test(id)) return notFound()

  const { data, error } = await supabaseAdmin.from('saved_report_templates').delete().eq('id', id).select('id').maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!data) return notFound()
  return NextResponse.json({ success: true })
}
