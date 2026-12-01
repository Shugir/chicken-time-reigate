import { describe, it, expect } from 'vitest'
import {
  bagChip,
  completedToday,
  isCompletedToday,
  manifestLineCount,
  shiftStripLabel,
  shiftSummary,
  startOfLondonDay,
  type DriverCompletedRow,
  type DriverOrderItem,
} from './view'

const START = new Date('2026-12-01T00:00:00.000Z')

const item = (over: Partial<DriverOrderItem> & { id: string }): DriverOrderItem => ({
  item_name: 'Chicken Meal',
  quantity: 1,
  unit_price: 4.5,
  extras: [],
  removals: [],
  spicy_level: null,
  additions: [],
  notes: null,
  deal_id: null,
  deal_instance: null,
  deal_unit_price: null,
  ...over,
})

describe('bagChip', () => {
  it('counts deal packs and individual lines apart, and says so in words', () => {
    const chip = bagChip([
      // One Variety Bucket: four children, one box.
      item({ id: '1', item_name: 'Wings', deal_id: 'd1', deal_instance: 1 }),
      item({ id: '2', item_name: 'Fries', deal_id: 'd1', deal_instance: 1 }),
      // Two standalone lines, one of them two units.
      item({ id: '3', item_name: 'Sprite' }),
      item({ id: '4', item_name: 'Coke' }),
      item({ id: '5', item_name: 'Coke' }),
    ])
    expect(chip).toMatchObject({ deals: 1, individuals: 2, items: 5 })
    expect(chip.label).toBe('1 Deal Pack · 2 Individual items')
  })

  it('pluralises a single individual item and several packs', () => {
    expect(bagChip([item({ id: '1' })]).label).toBe('1 Individual item')
    expect(bagChip([
      item({ id: '1', deal_id: 'd1', deal_instance: 1 }),
      item({ id: '2', deal_id: 'd2', deal_instance: 1 }),
    ]).label).toBe('2 Deal Packs')
  })

  it('never renders an empty manifest', () => {
    expect(bagChip([]).label).toBe('No items recorded')
  })
})

describe('manifestLineCount', () => {
  it('counts grouped lines, not raw rows, so duplicates do not force an expand', () => {
    const rows = [
      item({ id: '1', item_name: 'Coke' }),
      item({ id: '2', item_name: 'Coke' }),
      item({ id: '3', item_name: 'Coke' }),
    ]
    expect(manifestLineCount(rows)).toBe(1)
  })
})

describe('startOfLondonDay', () => {
  // The restaurant's day, not the server's: asserted against real GMT/BST midnights.
  it('resolves summer (BST) midnight as 23:00 the evening before, UTC', () => {
    // 2026-07-15 12:00 BST = 11:00Z. London is UTC+1, so midnight local is 23:00Z on the 14th.
    expect(startOfLondonDay(new Date('2026-07-15T11:00:00.000Z')).toISOString()).toBe('2026-07-14T23:00:00.000Z')
  })

  it('resolves winter (GMT) midnight as the same instant in UTC', () => {
    expect(startOfLondonDay(new Date('2026-12-15T11:00:00.000Z')).toISOString()).toBe('2026-12-15T00:00:00.000Z')
  })

  it('still returns the same midnight just after it, and on the day the clocks go back', () => {
    expect(startOfLondonDay(new Date('2026-12-15T00:30:00.000Z')).toISOString()).toBe('2026-12-15T00:00:00.000Z')
    // 25 Oct 2026 is the fall-back day, but only from 02:00: its midnight is still BST.
    expect(startOfLondonDay(new Date('2026-10-25T12:00:00.000Z')).toISOString()).toBe('2026-10-24T23:00:00.000Z')
    // The day after, the offset has changed and midnight is plain UTC again.
    expect(startOfLondonDay(new Date('2026-10-26T12:00:00.000Z')).toISOString()).toBe('2026-10-26T00:00:00.000Z')
  })
})

describe('isCompletedToday', () => {  it('counts only delivered drops closed since local midnight', () => {
    expect(isCompletedToday({ delivery_status: 'delivered', updated_at: '2026-12-01T09:15:00.000Z' }, START)).toBe(true)
    expect(isCompletedToday({ delivery_status: 'delivered', updated_at: '2026-11-30T23:59:59.000Z' }, START)).toBe(false)
  })

  it('ignores a returned or in-flight order whatever its timestamp', () => {
    expect(isCompletedToday({ delivery_status: 'returned', updated_at: '2026-12-01T09:15:00.000Z' }, START)).toBe(false)
    expect(isCompletedToday({ delivery_status: 'out_for_delivery', updated_at: '2026-12-01T09:15:00.000Z' }, START)).toBe(false)
    expect(isCompletedToday({ delivery_status: null, updated_at: '2026-12-01T09:15:00.000Z' }, START)).toBe(false)
  })

  it('treats an unparseable timestamp as not delivered', () => {
    expect(isCompletedToday({ delivery_status: 'delivered', updated_at: 'not-a-date' }, START)).toBe(false)
  })
})

describe('completedToday', () => {
  const row = (over: Partial<DriverCompletedRow> & { id: string; updated_at: string }): DriverCompletedRow => ({
    customer_name: 'Jane',
    delivery_address: '12 Bell Street',
    delivery_postcode: 'RH2 9AE',
    delivery_status: 'delivered',
    order_items: [{ quantity: 2 }, { quantity: 1 }],
    ...over,
  })

  it('returns newest first with the fields a driver card needs', () => {
    const out = completedToday([
      row({ id: 'older', updated_at: '2026-12-01T09:00:00.000Z' }),
      row({ id: 'newer', updated_at: '2026-12-01T10:00:00.000Z', customer_name: 'Sam', delivery_postcode: 'RH1 1AA' }),
      row({ id: 'yesterday', updated_at: '2026-11-30T10:00:00.000Z' }),
    ], START)

    expect(out.map((o) => o.id)).toEqual(['newer', 'older'])
    expect(out[0]).toMatchObject({
      id: 'newer',
      customer_name: 'Sam',
      delivery_postcode: 'RH1 1AA',
      delivered_at: '2026-12-01T10:00:00.000Z',
      itemCount: 3,
    })
  })

  it('caps the list so a long shift cannot grow it without bound', () => {
    const many = Array.from({ length: 80 }, (_, i) => row({
      id: `o${i}`,
      updated_at: new Date(START.getTime() + i * 60_000).toISOString(),
    }))
    expect(completedToday(many, START)).toHaveLength(50)
    // The cap keeps the newest, not the first 50.
    expect(completedToday(many, START)[0].id).toBe('o79')
  })
})

describe('shiftSummary', () => {
  const completed = [{}, {}, {}, {}].map((_, i) => ({
    id: `o${i}`, customer_name: null, delivery_address: null, delivery_postcode: null,
    delivered_at: '2026-12-01T10:00:00.000Z', itemCount: 1,
  }))

  it('multiplies the count by the per-delivery wage', () => {
    expect(shiftSummary(completed, 4.5)).toEqual({ completedCount: 4, perDeliveryWage: 4.5, estimatedEarnings: 18 })
  })

  it('rounds pence rather than floating point noise', () => {
    expect(shiftSummary(completed.slice(0, 3), 1.15).estimatedEarnings).toBe(3.45)
  })

  it('treats 0 / null / junk as "no wage configured" and earns nothing', () => {
    for (const wage of [0, null, undefined, NaN]) {
      expect(shiftSummary(completed, wage)).toEqual({ completedCount: 4, perDeliveryWage: null, estimatedEarnings: 0 })
    }
  })

  it('reports an empty shift without inventing money', () => {
    expect(shiftSummary([], 5)).toEqual({ completedCount: 0, perDeliveryWage: 5, estimatedEarnings: 0 })
  })
})

describe('shiftStripLabel', () => {
  it('reads "N drops · £X.XX" when a wage is configured', () => {
    expect(shiftStripLabel({ completedCount: 4, perDeliveryWage: 4.5, estimatedEarnings: 18 })).toBe('4 drops · £18.00')
    expect(shiftStripLabel({ completedCount: 1, perDeliveryWage: 4.5, estimatedEarnings: 4.5 })).toBe('1 drop · £4.50')
  })

  it('omits the money entirely when no wage is configured', () => {
    expect(shiftStripLabel({ completedCount: 3, perDeliveryWage: null, estimatedEarnings: 0 })).toBe('3 drops')
  })
})
