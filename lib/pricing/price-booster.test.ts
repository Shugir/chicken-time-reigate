import { describe, it, expect } from 'vitest'
import {
  applyAdjustment, boostMenuRow, boostDeal, describeBooster, isBoostActiveNow, ukWeekday,
  validateBoosterInput, affectedItems, rowToBooster, type PriceBooster,
} from './price-booster'

const base: PriceBooster = {
  mode: 'all', enabled: true, adjustment_type: 'percent', amount: 10,
  include_options: false, include_deals: false, days: [], categories: [], products: [], per_product: false,
}
const b = (over: Partial<PriceBooster>): PriceBooster => ({ ...base, ...over })

// Wed 10 Dec 2025 12:00 UTC (GMT, UK = Wed); Fri 4 Jul 2025 23:30 UTC (BST, UK = Sat 00:30)
const WED = new Date('2025-12-10T12:00:00Z')
const BST_SAT_0030 = new Date('2025-07-04T23:30:00Z')
const GMT_FRI_2330 = new Date('2025-12-05T23:30:00Z')

const burger = { id: 'b1', name: 'Burger', category: 'Burgers', price: '5.99', compare_at_price: null,
  add_ons: [{ name: 'Cheese', price: 0.5 }, { name: 'Free Sauce', price: 0 }],
  spicy_levels: [{ name: 'Hot', price: 0.3 }], extras: [{ name: 'Legacy', price: 1 }] }

describe('applyAdjustment — pence math', () => {
  it('percent rounds to the nearest penny', () => {
    expect(applyAdjustment(5.99, { type: 'percent', amount: 10 })).toBe(6.59) // 658.9p
    expect(applyAdjustment(9.99, { type: 'percent', amount: 5 })).toBe(10.49) // 1048.95p
    expect(applyAdjustment(0.1, { type: 'percent', amount: 12.5 })).toBe(0.11)
  })
  it('fixed adds whole pence with no float drift', () => {
    expect(applyAdjustment(0.1, { type: 'fixed', amount: 0.2 })).toBe(0.3)
    expect(applyAdjustment(5.99, { type: 'fixed', amount: 0.5 })).toBe(6.49)
  })
  it('free stays free and nothing goes negative', () => {
    expect(applyAdjustment(0, { type: 'fixed', amount: 1 })).toBe(0)
    expect(applyAdjustment(-1, { type: 'percent', amount: 10 })).toBe(0)
    expect(applyAdjustment(Number.NaN, { type: 'percent', amount: 10 })).toBe(0)
  })
})

describe('ukWeekday — Europe/London, not UTC', () => {
  it('reads the UK day', () => {
    expect(ukWeekday(WED)).toBe(3)
  })
  it('BST: 23:30 UTC Friday is already Saturday in the UK', () => {
    expect(ukWeekday(BST_SAT_0030)).toBe(6)
  })
  it('GMT: 23:30 UTC Friday is still Friday in the UK', () => {
    expect(ukWeekday(GMT_FRI_2330)).toBe(5)
  })
})

describe('mode: all', () => {
  it('boosts the base price only, by % and by £', () => {
    expect(boostMenuRow(burger, base, WED).price).toBe(6.59)
    expect(boostMenuRow(burger, b({ adjustment_type: 'fixed', amount: 0.5 }), WED).price).toBe(6.49)
    expect(boostMenuRow(burger, base, WED).add_ons).toEqual(burger.add_ons)
  })
  it('options/variants/extras boost only when include_options is on; free options stay free', () => {
    const row = boostMenuRow(burger, b({ include_options: true }), WED)
    expect(row.add_ons).toEqual([{ name: 'Cheese', price: 0.55 }, { name: 'Free Sauce', price: 0 }])
    expect(row.spicy_levels).toEqual([{ name: 'Hot', price: 0.33 }])
    expect(row.extras).toEqual([{ name: 'Legacy', price: 1.1 }])
  })
  it('off or missing booster leaves the row untouched (same object)', () => {
    expect(boostMenuRow(burger, b({ enabled: false }), WED)).toBe(burger)
    expect(boostMenuRow(burger, null, WED)).toBe(burger)
  })
  it('never mutates the base row', () => {
    boostMenuRow(burger, b({ include_options: true }), WED)
    expect(burger.price).toBe('5.99')
    expect(burger.add_ons[0].price).toBe(0.5)
  })
  it('keeps a compare-at price above the new price', () => {
    expect(boostMenuRow({ ...burger, compare_at_price: 7 }, base, WED).compare_at_price).toBe(7.7)
  })
})

describe('mode: days', () => {
  const fri_sat_sun = b({ mode: 'days', days: [5, 6, 7], adjustment_type: 'fixed', amount: 0.5 })
  it('boosts on a selected UK day only', () => {
    expect(boostMenuRow(burger, fri_sat_sun, WED).price).toBe('5.99')
    expect(boostMenuRow(burger, fri_sat_sun, BST_SAT_0030).price).toBe(6.49)
    expect(isBoostActiveNow(b({ mode: 'days', days: [5] }), BST_SAT_0030)).toBe(false)
  })
  it('percent too', () => {
    expect(boostMenuRow(burger, b({ mode: 'days', days: [3] }), WED).price).toBe(6.59)
  })
})

describe('mode: category', () => {
  const cat = b({ mode: 'category', categories: ['burgers'], adjustment_type: 'fixed', amount: 1 })
  it('matches category case-insensitively and skips others', () => {
    expect(boostMenuRow(burger, cat, WED).price).toBe(6.99)
    expect(boostMenuRow({ ...burger, category: 'Wings' }, cat, WED).price).toBe('5.99')
  })
  it('percent too', () => {
    expect(boostMenuRow(burger, b({ mode: 'category', categories: ['Burgers'] }), WED).price).toBe(6.59)
  })
})

describe('mode: products', () => {
  it('shared boost applies to selected products only', () => {
    const p = b({ mode: 'products', products: [{ id: 'b1' }], adjustment_type: 'fixed', amount: 0.25 })
    expect(boostMenuRow(burger, p, WED).price).toBe(6.24)
    expect(boostMenuRow({ ...burger, id: 'x' }, p, WED).price).toBe('5.99')
  })
  it('per-product boosts override the shared one, options included', () => {
    const p = b({
      mode: 'products', per_product: true, include_options: true,
      products: [{ id: 'b1', adjustment_type: 'percent', amount: 20 }, { id: 'b2', adjustment_type: 'fixed', amount: 1 }],
    })
    const row = boostMenuRow(burger, p, WED)
    expect(row.price).toBe(7.19)
    expect(row.add_ons[0].price).toBe(0.6)
    expect(boostMenuRow({ ...burger, id: 'b2' }, p, WED).price).toBe(6.99)
  })
})

describe('boostDeal', () => {
  const deal = { id: 'd', price: '9.99', config: { price: 9.99, price_type: 'fixed', groups: [] } }
  it('deals stay at their price unless included', () => {
    expect(boostDeal(deal, base, WED)).toBe(deal)
    const out = boostDeal(deal, b({ include_deals: true }), WED)
    expect(out.price).toBe(10.99)
    expect((out.config as { price: number }).price).toBe(10.99)
  })
  it('percent-off deals have no own price to boost', () => {
    const pct = { price: null, config: { price_type: 'percent', discount_percent: 20 } }
    expect(boostDeal(pct, b({ include_deals: true }), WED).config).toEqual(pct.config)
  })
  it('only All Products / By Days may boost deals', () => {
    expect(boostDeal(deal, b({ mode: 'category', categories: ['x'], include_deals: true }), WED)).toBe(deal)
  })
})

describe('describeBooster (admin header)', () => {
  it('formats each mode', () => {
    expect(describeBooster(base, WED)).toBe('All Products (+10%)')
    const days = b({ mode: 'days', days: [7, 5, 6], adjustment_type: 'fixed', amount: 0.5 })
    expect(describeBooster(days, BST_SAT_0030)).toBe('By Days (+£0.50 on Fri, Sat, Sun • Active today)')
    expect(describeBooster(days, WED)).toBe('By Days (+£0.50 on Fri, Sat, Sun • Scheduled, inactive today)')
    expect(describeBooster(b({ mode: 'category', categories: ['Burgers', 'Wings'] }), WED)).toBe('By Category (+10% on Burgers, Wings)')
    expect(describeBooster(b({ mode: 'products', products: [{ id: 'a' }] }), WED)).toBe('By Selected Products (+10% on 1 product)')
  })
})

describe('affectedItems', () => {
  it('counts what the booster would raise', () => {
    const items = [burger, { ...burger, id: 'w', category: 'Wings' }]
    expect(affectedItems(base, items)).toHaveLength(2)
    expect(affectedItems(b({ mode: 'category', categories: ['wings'] }), items)).toHaveLength(1)
  })
})

describe('validateBoosterInput', () => {
  const ok = { enabled: true, adjustment_type: 'percent', amount: 10 }
  it('accepts a sane boost', () => {
    expect(validateBoosterInput('all', ok)).toMatchObject({ ok: true, value: { amount: 10, enabled: true } })
  })
  it('caps typos: 500% and £50 are refused; negatives too', () => {
    expect(validateBoosterInput('all', { ...ok, amount: 500 }).ok).toBe(false)
    expect(validateBoosterInput('all', { ...ok, adjustment_type: 'fixed', amount: 50 }).ok).toBe(false)
    expect(validateBoosterInput('all', { ...ok, amount: -1 }).ok).toBe(false)
  })
  it('turning on needs an amount above 0 and the mode’s targets', () => {
    expect(validateBoosterInput('all', { ...ok, amount: 0 }).ok).toBe(false)
    expect(validateBoosterInput('all', { ...ok, amount: 0, enabled: false }).ok).toBe(true)
    expect(validateBoosterInput('days', ok).ok).toBe(false)
    expect(validateBoosterInput('days', { ...ok, days: [8] }).ok).toBe(false)
    expect(validateBoosterInput('category', ok).ok).toBe(false)
    expect(validateBoosterInput('products', ok).ok).toBe(false)
  })
  it('per-product boosts are each checked', () => {
    const body = { ...ok, per_product: true, products: [{ id: 'a', adjustment_type: 'percent', amount: 99 }] }
    expect(validateBoosterInput('products', body).ok).toBe(false)
  })
  it('include_deals only sticks on All / Days', () => {
    const r = validateBoosterInput('category', { ...ok, categories: ['x'], include_deals: true })
    expect(r.ok && r.value.include_deals).toBe(false)
  })
})

describe('rowToBooster', () => {
  it('reads numeric strings from Postgres', () => {
    expect(rowToBooster({ mode: 'all', enabled: true, adjustment_type: 'fixed', amount: '0.50', days: [5] })).toMatchObject({ amount: 0.5, days: [5] })
  })
})
