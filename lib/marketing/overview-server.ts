// Reads everything on /admin/marketing/overview except the visibility check. Server only.

import { supabaseAdmin } from '@/lib/supabase-admin'
import { dealStats } from '@/lib/reports/engine'
import { fetchAll, loadReportInput } from '@/lib/reports/load'
import { londonDayStartIso, londonToday } from '@/lib/reports/periods'
import { analyticsReport, type AnalyticsTotals } from '@/lib/vouchers/analytics'
import type { PaidOrderFields } from '@/lib/admin/pipeline'
import { conversionPct, periodStarts, promoUse, trafficIn, trendStart, type PeriodId, type Traffic, type TrafficDay } from './overview'

interface OrderStats { orders: number; gross_pence: number; refunds_pence: number; new_customers: number; returning_customers: number }
export interface PeriodFigures extends Traffic {
  id: PeriodId
  orders: number
  netPence: number
  aovPence: number | null
  conversion: number | null
  newCustomers: number
  returningCustomers: number
}

type Reply<T> = { data: T | null; error: { message: string } | null; count?: number | null }
async function read<T>(query: PromiseLike<Reply<T>>): Promise<T> {
  const { data, error } = await query
  if (error) throw new Error(error.message)
  return data as T
}
async function countOf(query: PromiseLike<Reply<unknown>>): Promise<number> {
  const { count, error } = await query
  if (error) throw new Error(error.message)
  return count ?? 0
}
/** One failed panel says so on the page; it does not take the others with it. */
const panel = <T>(name: string, work: Promise<T>): Promise<T | null> =>
  work.catch((err) => { console.error(`Marketing overview: ${name} failed`, err); return null })

const orderStats = async (from: string, to: string) =>
  (await read<OrderStats[]>(supabaseAdmin.rpc('marketing_order_stats', { p_from: from, p_to: to })))[0]

async function loadPerformance(now: Date) {
  const today = londonToday(now)
  const starts = periodStarts(today)
  const traffic = await read<{ since: string | null; days: TrafficDay[]; pages: { path: string; views: number }[] }>(
    supabaseAdmin.rpc('site_traffic', { p_from: trendStart('month', today), p_pages_from: starts.month }))
  const periods = await Promise.all((['today', 'week', 'month'] as const).map(async (id): Promise<PeriodFigures> => {
    const from = londonDayStartIso(starts[id])
    const stats = await orderStats(from, now.toISOString())
    const visits = trafficIn(traffic.days, starts[id])
    // Orders from before counting began have no visitors to be compared with.
    const partial = traffic.since !== null && Date.parse(traffic.since) > Date.parse(from)
    const compared = partial ? (await orderStats(traffic.since!, now.toISOString())).orders : stats.orders
    return {
      id, ...visits, orders: stats.orders, netPence: stats.gross_pence - stats.refunds_pence,
      aovPence: stats.orders ? Math.round(stats.gross_pence / stats.orders) : null, conversion: conversionPct(compared, visits.visitors),
      newCustomers: stats.new_customers, returningCustomers: stats.returning_customers,
    }
  }))
  return { ...traffic, periods }
}

async function loadCampaigns(now: Date) {
  const nowIso = now.toISOString()
  const today = londonToday(now)
  const monthStart = periodStarts(today).month
  const month = londonDayStartIso(monthStart)
  const head = { count: 'exact', head: true } as const
  const prefs = () => supabaseAdmin.from('customer_marketing_preferences').select('user_id', head)

  const [campaigns, codes, vouchers, promotions, promoOrders, subscribers, joined, left, deals] = await Promise.all([
    countOf(supabaseAdmin.from('voucher_campaigns').select('id', head).eq('is_active', true).is('deleted_at', null)),
    countOf(supabaseAdmin.from('vouchers').select('id', head).eq('status', 'active').eq('uses_count', 0).is('deleted_at', null).lte('valid_from', nowIso).gt('expires_at', nowIso)),
    read<AnalyticsTotals>(supabaseAdmin.rpc('voucher_analytics', { p_from: month })),
    read<{ code: string | null; promo_type: string; start_date: string | null; end_date: string | null }[]>(
      supabaseAdmin.from('promotions').select('code, promo_type, start_date, end_date').eq('is_active', true).in('promo_type', ['VOUCHER', 'AUTO_APPLY'])),
    fetchAll<PaidOrderFields & { promo_code_used: string | null }>((a, b) => supabaseAdmin.from('orders')
      .select('status, stripe_payment_intent_id, accepted_at, refunded_amount, promo_code_used').not('promo_code_used', 'is', null)
      .gte('created_at', month).order('created_at').order('id').range(a, b)),
    countOf(prefs().eq('marketing_email_opt_in', true)),
    countOf(prefs().eq('marketing_email_opt_in', true).gte('marketing_opt_in_updated_at', month)),
    countOf(prefs().gte('marketing_unsubscribed_at', month)),
    loadReportInput('deals', { from: monthStart, to: today }, 'month').then(({ input }) => dealStats(input).deals),
  ])
  const live = promotions.filter((p) => (!p.start_date || p.start_date <= nowIso) && (!p.end_date || p.end_date >= nowIso))
  return {
    campaigns, codes, vouchers: analyticsReport(vouchers),
    promos: promoUse(live.flatMap((p) => (p.promo_type === 'VOUCHER' && p.code ? [p.code] : [])), promoOrders),
    flashDeals: live.filter((p) => p.promo_type === 'AUTO_APPLY').length,
    subscribers, joined, left,
    deals: [...deals].sort((a, b) => b.net - a.net || b.redemptions - a.redemptions).slice(0, 5)
      .map((d) => ({ name: d.name, sold: d.redemptions, netPence: d.net, savedPence: d.gross - d.net })),
  }
}

export async function loadMarketingOverview(now = new Date()) {
  const [performance, campaigns] = await Promise.all([panel('performance', loadPerformance(now)), panel('campaigns', loadCampaigns(now))])
  return { today: londonToday(now), performance, campaigns }
}
