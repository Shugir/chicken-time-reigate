import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { requireReports } from '@/lib/reports/require-reports'
import { TEMPLATE_COLS, parseTemplate } from '@/lib/reports/builder'

export const dynamic = 'force-dynamic'

// ponytail: one capped list; a shop saves a handful of layouts, not hundreds.
const TEMPLATE_LIMIT = 200

/** GET → saved Report Builder templates, most recently changed first. */
export async function GET() {
  const gate = await requireReports()
  if ('response' in gate) return gate.response

  const { data, error } = await supabaseAdmin.from('saved_report_templates').select(TEMPLATE_COLS)
    .order('updated_at', { ascending: false }).limit(TEMPLATE_LIMIT)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ templates: data ?? [] })
}

/** POST { name, description, config } → the saved template. */
export async function POST(request: NextRequest) {
  const gate = await requireReports()
  if ('response' in gate) return gate.response

  const parsed = parseTemplate(await request.json().catch(() => null))
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })
  const { name, description, config } = parsed.value

  const { data, error } = await supabaseAdmin.from('saved_report_templates')
    .insert({ name, description, config_json: config, created_by: gate.perms.email })
    .select(TEMPLATE_COLS).single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ template: data }, { status: 201 })
}
