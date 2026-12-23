import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { getUserPermissions, hasPermission } from '@/lib/get-user-permissions'
import { validateLoyaltyRates } from '@/lib/loyalty/rates'

export const dynamic = 'force-dynamic'

const FIELDS = 'id, points_per_pound_earned, points_per_pound_spent, updated_at, updated_by'
const HISTORY_LIMIT = 20

const newestFirst = (limit: number) =>
  supabaseAdmin.from('loyalty_rates').select(FIELDS).order('id', { ascending: false }).limit(limit)

/** The rates in force, and for loyalty staff the latest changes. */
export async function GET() {
  // The promotions form prices money-off rewards from the rate, so it may read it too.
  const perms = await getUserPermissions()
  const manages = perms !== null && hasPermission(perms, 'Loyalty')
  if (!perms || !(manages || hasPermission(perms, 'Promotions'))) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const { data, error } = await newestFirst(HISTORY_LIMIT)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!data?.length) return NextResponse.json({ error: 'Loyalty rates not found. Has the migration been applied?' }, { status: 500 })

  const { points_per_pound_earned, points_per_pound_spent } = data[0]
  return NextResponse.json({
    rates: { points_per_pound_earned, points_per_pound_spent },
    ...(manages && { history: data }),
  })
}

/** Saves both rates as a new row, so the row it replaces stays as the record of the change. */
export async function PUT(request: NextRequest) {
  const perms = await getUserPermissions()
  if (!perms || !hasPermission(perms, 'Loyalty')) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const parsed = validateLoyaltyRates(await request.json().catch(() => null))
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })

  const { error } = await supabaseAdmin.from('loyalty_rates').insert({ ...parsed.value, updated_by: perms.email })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const { data: history, error: readError } = await newestFirst(HISTORY_LIMIT)
  if (readError) return NextResponse.json({ error: readError.message }, { status: 500 })
  return NextResponse.json({ rates: parsed.value, history })
}
