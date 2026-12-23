import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { refuse, voucherAdminRoute } from '@/lib/vouchers/admin-route'
import { analyticsReport, isRange, rangeStart, type AnalyticsTotals } from '@/lib/vouchers/analytics'

export const dynamic = 'force-dynamic'

export const GET = voucherAdminRoute(async ({ request }) => {
  const range = request.nextUrl.searchParams.get('range') ?? '30d'
  if (!isRange(range)) return refuse(400, 'Choose a period from the list.')
  const { data, error } = await supabaseAdmin.rpc('voucher_analytics', { p_from: rangeStart(range, new Date()) })
  if (error) throw error
  return NextResponse.json({ range, ...analyticsReport(data as AnalyticsTotals) })
})
