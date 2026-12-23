import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { adjustPoints } from '@/lib/loyalty/adjust-points'
import { getUserPermissions, hasPermission } from '@/lib/get-user-permissions'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  // The users screen shows balances alongside accounts, so it reads this too.
  const perms = await getUserPermissions()
  if (!perms || !(hasPermission(perms, 'Loyalty') || hasPermission(perms, 'UserControl'))) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const q = request.nextUrl.searchParams.get('q')?.trim().toLowerCase() ?? ''

  // The balance the customer sees. The history is not summed: it is only a record of changes.
  const [{ data: profiles, error }, { data: usersData }] = await Promise.all([
    supabaseAdmin.from('profiles').select('id, loyalty_points').order('loyalty_points', { ascending: false }),
    supabaseAdmin.auth.admin.listUsers({ perPage: 1000 }),
  ])

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const emailMap = new Map<string, string>()
  for (const u of usersData?.users ?? []) emailMap.set(u.id, u.email ?? '')

  let leaderboard = (profiles ?? [])
    .map((p) => ({ user_id: p.id as string, email: emailMap.get(p.id) ?? '—', balance: (p.loyalty_points as number | null) ?? 0 }))

  if (q) leaderboard = leaderboard.filter((u) => u.email.toLowerCase().includes(q))

  return NextResponse.json(leaderboard)
}

export async function POST(request: NextRequest) {
  const perms = await getUserPermissions()
  if (!perms || !hasPermission(perms, 'Loyalty')) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const { user_id, points, type, note } = await request.json()

  if (typeof user_id !== 'string' || !user_id || typeof points !== 'number' || !['admin_credit', 'admin_debit'].includes(type)) {
    return NextResponse.json({ error: 'Invalid payload' }, { status: 400 })
  }

  const result = await adjustPoints(user_id, type === 'admin_debit' ? -Math.abs(points) : Math.abs(points), note)
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status })
  return NextResponse.json({ success: true, balance: result.balance, applied: result.applied })
}
