// Voucher return on investment: turns the totals from voucher_analytics into what the
// Analytics tab shows. Pure. Money is integer pence.

import { addDays, londonDayStartIso, londonToday } from '@/lib/reports/periods'

export const RANGES = [
  { id: '7d', label: 'Last 7 days', days: 7 },
  { id: '30d', label: 'Last 30 days', days: 30 },
  { id: '90d', label: 'Last 90 days', days: 90 },
  { id: 'all', label: 'All time', days: null },
] as const
export type RangeId = (typeof RANGES)[number]['id']
export const isRange = (v: unknown): v is RangeId => RANGES.some((r) => r.id === v)

/** The start of the first London day in the range, today included. Null for all time. */
export function rangeStart(range: RangeId, now: Date): string | null {
  const days = RANGES.find((r) => r.id === range)!.days
  return days === null ? null : londonDayStartIso(addDays(londonToday(now), 1 - days))
}

export const CHANNELS = [
  { id: 'signup', label: 'Auto signup' },
  { id: 'direct', label: 'Single / segment email' },
  { id: 'booklet', label: 'Booklet email' },
  { id: 'print', label: 'Anonymous A5 print' },
] as const

interface Totals {
  issued: number
  /** Codes issued in the period that have been redeemed at least once. */
  used: number
  /** Every redemption in the period, whenever the code was issued. */
  redeemed: number
  discount_pence: number
  revenue_pence: number
}
interface Orders { orders: number; revenue_pence: number }

/** What the voucher_analytics function returns. */
export interface AnalyticsTotals {
  channels: (Totals & { channel: string })[]
  top: (Totals & { id: string; is_booklet: boolean; name: string })[]
  orders: { voucher: Orders; regular: Orders }
}

export interface Performance extends Totals {
  /** Share of the codes issued in the period that were used, in percent. Null when none were issued. */
  rate: number | null
  /** Pounds taken for each pound of discount. Null when nothing was given away. */
  roi: number | null
}
export interface AnalyticsReport {
  total: Performance
  channels: (Performance & { id: string; label: string })[]
  top: (Performance & { id: string; is_booklet: boolean; name: string })[]
  aov: { voucher: number | null; regular: number | null; voucherOrders: number; regularOrders: number; upliftPercent: number | null }
}

const tenths = (n: number) => Math.round(n * 10) / 10
const measure = <T extends Totals>(t: T): T & Performance => ({
  ...t, rate: t.issued ? tenths((t.used / t.issued) * 100) : null, roi: t.discount_pence ? tenths(t.revenue_pence / t.discount_pence) : null,
})
const average = (o: Orders) => (o.orders ? Math.round(o.revenue_pence / o.orders) : null)
const NONE: Totals = { issued: 0, used: 0, redeemed: 0, discount_pence: 0, revenue_pence: 0 }

export function analyticsReport({ channels, top, orders }: AnalyticsTotals): AnalyticsReport {
  const total = channels.reduce<Totals>((sum, c) => ({
    issued: sum.issued + c.issued, used: sum.used + c.used, redeemed: sum.redeemed + c.redeemed,
    discount_pence: sum.discount_pence + c.discount_pence, revenue_pence: sum.revenue_pence + c.revenue_pence,
  }), NONE)
  const [voucher, regular] = [average(orders.voucher), average(orders.regular)]
  return {
    total: measure(total),
    // Always all four, so a channel nobody has tried is seen to be empty.
    channels: CHANNELS.map((c) => ({ ...measure({ ...NONE, ...channels.find((row) => row.channel === c.id) }), id: c.id, label: c.label })),
    top: top.map(measure),
    aov: {
      voucher, regular, voucherOrders: orders.voucher.orders, regularOrders: orders.regular.orders,
      upliftPercent: voucher !== null && regular ? tenths(((voucher - regular) / regular) * 100) : null,
    },
  }
}
