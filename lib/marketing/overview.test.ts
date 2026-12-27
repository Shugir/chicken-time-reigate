import { describe, expect, it } from 'vitest'
import { conversionPct, periodStarts, promoUse, readiness, trafficIn, trafficTrend } from './overview'
import type { AuditCheck } from './visibility-audit'

const day = (d: string, visitors: number) => ({ day: d, visitors, sessions: visitors + 1, views: visitors * 3 })
const days = [day('2026-11-30', 5), day('2026-12-26', 10), day('2026-12-27', 4)]

describe('traffic', () => {
  it('starts today, this week (Monday) and this month on London days', () => {
    expect(periodStarts('2026-12-27')).toEqual({ today: '2026-12-27', week: '2026-12-21', month: '2026-12-01' })
  })
  it('adds up the days in a period', () => {
    expect(trafficIn(days, '2026-12-21')).toEqual({ visitors: 14, sessions: 16, views: 42 })
    expect(trafficIn([], '2026-12-21')).toEqual({ visitors: 0, sessions: 0, views: 0 })
  })
  it('shows 30 days, 12 weeks or 12 months, empty ones included', () => {
    const daily = trafficTrend(days, 'day', '2026-12-27')
    expect([daily.length, daily[0].key, daily[29]]).toEqual([30, '2026-11-28', { key: '2026-12-27', label: '27 Dec 2026', visitors: 4, sessions: 5, views: 12 }])
    const weekly = trafficTrend(days, 'week', '2026-12-27')
    expect([weekly.length, weekly[11].key, weekly[11].visitors]).toEqual([12, '2026-12-21', 14])
    const monthly = trafficTrend(days, 'month', '2026-12-27')
    expect([monthly.length, monthly[0].key, monthly[10].visitors, monthly[11].visitors]).toEqual([12, '2026-01', 5, 14])
  })
  it('has no conversion rate without visitors', () => {
    expect(conversionPct(1, 0)).toBeNull()
    expect(conversionPct(3, 40)).toBe(7.5)
  })
})

it('counts promo codes on paid orders only, whatever the case', () => {
  const order = (promo_code_used: string, status = 'delivered') => ({ status, promo_code_used, discount_applied: '2.50' })
  expect(promoUse(['SAVE10', 'NEW'], [order('save10'), order('SAVE10'), order('SAVE10', 'cancelled'), order('1234-5678-9012')]))
    .toEqual([{ code: 'SAVE10', uses: 2 }, { code: 'NEW', uses: 0 }])
})

it('a readiness tile is as good as its worst check', () => {
  const check = (id: string, status: AuditCheck['status']) => ({ id, status, group: 'seo', label: id, detail: `${id} detail`, fixHref: null }) as AuditCheck
  const tiles = readiness([check('sitemap', 'pass'), check('schema-nap', 'warning'), check('schema-menu', 'pass'), check('llms', 'action')])
  expect(tiles.map((t) => [t.label, t.status])).toEqual([['Sitemap', 'pass'], ['Structured data', 'warning'], ['Reigate local search', 'warning'], ['llms.txt AI guide', 'action']])
  expect(tiles[1].detail).toBe('schema-nap detail')
})
