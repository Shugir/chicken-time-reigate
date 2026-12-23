import { describe, expect, it } from 'vitest'
import { analyticsReport, rangeStart, type AnalyticsTotals } from './analytics'

describe('rangeStart', () => {
  it('counts whole London days, today included', () => {
    expect(rangeStart('7d', new Date('2026-12-23T12:00:00Z'))).toBe('2026-12-17T00:00:00.000Z')
    // 23:30 UTC is already the next day in London in summer.
    expect(rangeStart('7d', new Date('2027-06-30T23:30:00Z'))).toBe('2027-06-24T23:00:00.000Z')
    expect(rangeStart('all', new Date())).toBeNull()
  })
})

describe('analyticsReport', () => {
  const totals: AnalyticsTotals = {
    channels: [
      { channel: 'print', issued: 300, used: 20, redeemed: 30, discount_pence: 15000, revenue_pence: 60000 },
      { channel: 'signup', issued: 100, used: 30, redeemed: 30, discount_pence: 15000, revenue_pence: 75000 },
    ],
    top: [{ id: 'a', is_booklet: true, name: 'Winter', issued: 0, used: 0, redeemed: 2, discount_pence: 0, revenue_pence: 4000 }],
    orders: { voucher: { orders: 60, revenue_pence: 135000 }, regular: { orders: 100, revenue_pence: 180000 } },
  }
  it('adds the channels up, and rates the codes issued rather than the redemptions', () => {
    const r = analyticsReport(totals)
    expect(r.total).toEqual({ issued: 400, used: 50, redeemed: 60, discount_pence: 30000, revenue_pence: 135000, rate: 12.5, roi: 4.5 })
    expect(r.channels.map((c) => [c.id, c.issued, c.roi])).toEqual([['signup', 100, 5], ['direct', 0, null], ['booklet', 0, null], ['print', 300, 4]])
    expect(r.top[0]).toMatchObject({ rate: null, roi: null })
    expect(r.aov).toEqual({ voucher: 2250, regular: 1800, voucherOrders: 60, regularOrders: 100, upliftPercent: 25 })
  })
  it('has no made-up figures for an empty period', () => {
    const none = { orders: 0, revenue_pence: 0 }
    const r = analyticsReport({ channels: [], top: [], orders: { voucher: none, regular: none } })
    expect(r.total).toMatchObject({ issued: 0, rate: null, roi: null })
    expect(r.aov).toMatchObject({ voucher: null, regular: null, upliftPercent: null })
  })
})
