// The sums behind /admin/marketing/overview. Pure; the rows are read in overview-server.ts.

import { isPaidSale, type PaidOrderFields } from '@/lib/admin/pipeline'
import { addDays, bucketKeys, bucketLabel, bucketOf, mondayOf } from '@/lib/reports/periods'
import type { AuditCheck, AuditStatus } from './visibility-audit'

export interface Traffic { visitors: number; sessions: number; views: number }
export type TrafficDay = Traffic & { day: string }
export const TREND_MODES = ['day', 'week', 'month'] as const
export type TrendMode = (typeof TREND_MODES)[number]
export type PeriodId = 'today' | 'week' | 'month'

export const periodStarts = (today: string): Record<PeriodId, string> => ({ today, week: mondayOf(today), month: `${today.slice(0, 7)}-01` })

const add = (t: Traffic, d: Traffic) => { t.visitors += d.visitors; t.sessions += d.sessions; t.views += d.views }

export function trafficIn(days: TrafficDay[], from: string): Traffic {
  const total = { visitors: 0, sessions: 0, views: 0 }
  for (const d of days) if (d.day >= from) add(total, d)
  return total
}

/** The first day each trend shows: 30 days, 12 weeks or 12 months, ending today. */
export function trendStart(mode: TrendMode, today: string): string {
  if (mode === 'day') return addDays(today, -29)
  if (mode === 'week') return addDays(mondayOf(today), -77)
  const [year, month] = today.split('-').map(Number)
  return new Date(Date.UTC(year, month - 12, 1)).toISOString().slice(0, 10)
}

export function trafficTrend(days: TrafficDay[], mode: TrendMode, today: string): (Traffic & { key: string; label: string })[] {
  const from = trendStart(mode, today)
  const buckets = new Map(bucketKeys({ from, to: today }, mode).map((key) => [key, { key, label: bucketLabel(key, mode), visitors: 0, sessions: 0, views: 0 }]))
  for (const d of days) {
    const bucket = d.day >= from ? buckets.get(bucketOf(d.day, mode)) : undefined
    if (bucket) add(bucket, d)
  }
  return [...buckets.values()]
}

/** Orders per hundred visitors. Null while there is nobody to compare with. */
export const conversionPct = (orders: number, visitors: number) => (visitors > 0 ? (orders / visitors) * 100 : null)

/** How often each promo code was used on a paid order. */
export function promoUse(codes: string[], orders: (PaidOrderFields & { promo_code_used: string | null })[]): { code: string; uses: number }[] {
  const used = orders.filter(isPaidSale).map((o) => o.promo_code_used?.trim().toUpperCase())
  return codes.map((code) => ({ code, uses: used.filter((u) => u === code.trim().toUpperCase()).length })).sort((a, b) => b.uses - a.uses)
}

const TILES: { label: string; ids: string[] }[] = [
  { label: 'Sitemap', ids: ['sitemap'] },
  { label: 'Structured data', ids: ['schema-nap', 'schema-menu'] },
  { label: 'Reigate local search', ids: ['geo-profile', 'schema-nap', 'meta-tags', 'site-live'] },
  { label: 'llms.txt AI guide', ids: ['llms'] },
  { label: 'AI search crawlers', ids: ['ai-search'] },
]
const RANK: Record<AuditStatus, number> = { pass: 0, warning: 1, action: 2 }

/** The visibility checks grouped into tiles, each showing its worst check. */
export function readiness(checks: AuditCheck[]): { label: string; status: AuditStatus; detail: string }[] {
  return TILES.flatMap(({ label, ids }) => {
    const found = ids.flatMap((id) => checks.filter((c) => c.id === id))
    if (found.length === 0) return []
    const worst = found.reduce((a, b) => (RANK[b.status] > RANK[a.status] ? b : a))
    return [{ label, status: worst.status, detail: worst.detail }]
  })
}
