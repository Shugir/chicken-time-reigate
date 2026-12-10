import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { requireReports } from '@/lib/reports/require-reports'
import { isCategory, isPaymentMethod, parseExpense } from '@/lib/reports/expenses'
import { isYmd } from '@/lib/reports/periods'

export const dynamic = 'force-dynamic'

// ponytail: one capped page per range; a takeaway logs far fewer than this a year.
// Add paging if a range ever reports `truncated`.
export const EXPENSE_LIMIT = 5000

/** GET ?from=YYYY-MM-DD&to=YYYY-MM-DD&category=…&payment_method=… → expenses, newest first. */
export async function GET(request: NextRequest) {
  const gate = await requireReports()
  if ('response' in gate) return gate.response

  const sp = request.nextUrl.searchParams
  const from = sp.get('from')
  const to = sp.get('to')
  const category = sp.get('category')
  const method = sp.get('payment_method')
  if ((from && !isYmd(from)) || (to && !isYmd(to))) return NextResponse.json({ error: 'Dates must be YYYY-MM-DD.' }, { status: 400 })
  if (category && !isCategory(category)) return NextResponse.json({ error: 'Unknown category.' }, { status: 400 })
  if (method && !isPaymentMethod(method)) return NextResponse.json({ error: 'Unknown payment method.' }, { status: 400 })

  let query = supabaseAdmin.from('expenses').select('*')
  if (from) query = query.gte('expense_date', from)
  if (to) query = query.lte('expense_date', to)
  if (category) query = query.eq('category', category)
  if (method) query = query.eq('payment_method', method)
  const { data, error } = await query
    .order('expense_date', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(EXPENSE_LIMIT + 1)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const rows = data ?? []
  return NextResponse.json({ expenses: rows.slice(0, EXPENSE_LIMIT), truncated: rows.length > EXPENSE_LIMIT })
}

/** POST an expense (amounts in integer pence). */
export async function POST(request: NextRequest) {
  const gate = await requireReports()
  if ('response' in gate) return gate.response

  const parsed = parseExpense(await request.json().catch(() => null))
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })

  const { data, error } = await supabaseAdmin
    .from('expenses')
    .insert({ ...parsed.value, created_by: gate.perms.email })
    .select('*')
    .single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ expense: data }, { status: 201 })
}
