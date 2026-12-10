import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { requireReports } from '@/lib/reports/require-reports'
import { parseExpense } from '@/lib/reports/expenses'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** PATCH replaces every editable field (the form always sends the whole expense). */
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const gate = await requireReports()
  if ('response' in gate) return gate.response
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: 'Expense not found.' }, { status: 404 })

  const parsed = parseExpense(await request.json().catch(() => null))
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })

  const { data, error } = await supabaseAdmin
    .from('expenses')
    .update(parsed.value)
    .eq('id', id)
    .select('*')
    .maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!data) return NextResponse.json({ error: 'Expense not found.' }, { status: 404 })
  return NextResponse.json({ expense: data })
}

export async function DELETE(_request: NextRequest, { params }: Ctx) {
  const gate = await requireReports()
  if ('response' in gate) return gate.response
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: 'Expense not found.' }, { status: 404 })

  const { data, error } = await supabaseAdmin.from('expenses').delete().eq('id', id).select('id').maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!data) return NextResponse.json({ error: 'Expense not found.' }, { status: 404 })
  return NextResponse.json({ ok: true })
}
