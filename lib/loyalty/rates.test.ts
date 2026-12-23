import { describe, expect, it } from 'vitest'
import {
  customerRatesCopy, earnRateLabel, moneyOffPoints, pointsEarnedFor, rewardPointsCost, validateLoyaltyRates,
} from './rates'

const rates = (points_per_pound_earned: number, points_per_pound_spent = 100) => ({ points_per_pound_earned, points_per_pound_spent })

describe('validateLoyaltyRates', () => {
  it('accepts whole numbers from 1 to 10,000 and drops anything else sent with them', () => {
    expect(validateLoyaltyRates({ ...rates(1, 10_000), updated_by: 'someone@else' })).toEqual({ ok: true, value: rates(1, 10_000) })
  })

  it.each([0, -1, 1.5, NaN, Infinity, 10_001, '10', '', null, undefined, true, [10]])('refuses %s for either rate', (bad) => {
    expect(validateLoyaltyRates({ ...rates(10), points_per_pound_earned: bad })).toMatchObject({ ok: false, error: expect.stringMatching(/earned/) })
    expect(validateLoyaltyRates({ ...rates(10), points_per_pound_spent: bad })).toMatchObject({ ok: false, error: expect.stringMatching(/deducted/) })
  })

  it.each([null, undefined, 'x', 5, []])('refuses a body of %s', (body) => {
    expect(validateLoyaltyRates(body).ok).toBe(false)
  })
})

describe('earning', () => {
  it.each([
    [20, 10, 1, 200],
    [20, 7, 1.5, 210],
    [19.99, 10, 1, 199],   // rounds down
    [0.57, 100, 1, 57],    // 0.57 * 100 is 56.99999999999999
    [20, 10, 0.5, 100],
    [0, 10, 1, 0],
  ])('£%s at %s per £1, tier ×%s, earns %s', (subtotal, rate, tier, points) => {
    expect(pointsEarnedFor(subtotal, rates(rate), tier)).toBe(points)
  })
})

describe('redeeming', () => {
  it.each([[5, 100, 500], [2.5, 3, 8], [1.1, 100, 110], [0.01, 1, 1]])('£%s off at %s per £1 costs %s', (value, rate, points) => {
    expect(moneyOffPoints(value, rates(10, rate))).toBe(points)
  })

  it('prices only money-off rewards from the rate', () => {
    // Postgres numerics can arrive as strings.
    expect(rewardPointsCost({ discount_type: 'flat', discount_value: '5.00', points_cost: 40 }, rates(10, 200))).toBe(1000)
    for (const discount_type of ['percentage', 'free_delivery', 'free_item']) {
      expect(rewardPointsCost({ discount_type, discount_value: 10, points_cost: 40 }, rates(10, 200))).toBe(40)
    }
  })

  it('has no price for a reward nobody can redeem', () => {
    expect(rewardPointsCost({ discount_type: 'percentage', discount_value: 10, points_cost: null }, rates(10))).toBeNull()
    expect(rewardPointsCost({ discount_type: 'free_item', discount_value: 0, points_cost: 0 }, rates(10))).toBeNull()
  })
})

describe('customer copy', () => {
  it('states both rates, the first at the customer’s tier', () => {
    expect(customerRatesCopy(rates(10, 1000), 0.5)).toBe('You earn 5 points per £1. Money-off rewards cost 1,000 points per £1 off.')
    expect(earnRateLabel(rates(1), 1)).toBe('1 point per £1')
    expect(earnRateLabel(rates(1), 1.15)).toBe('1.15 points per £1')
  })
})
