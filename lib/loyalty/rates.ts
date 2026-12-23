/**
 * The two loyalty rates staff set on Admin > Loyalty Points, and the sums made from them.
 * Shared by checkout, the rewards catalogue and the admin screens so they always agree.
 * redeem_reward, which charges the points, makes the same sum as `rewardPointsCost` in SQL.
 */
export interface LoyaltyRates {
  /** Points earned per £1 of food, before the customer's tier multiplier. */
  points_per_pound_earned: number
  /** Points charged per £1 of a money-off reward. */
  points_per_pound_spent: number
}

export const DEFAULT_LOYALTY_RATES: LoyaltyRates = { points_per_pound_earned: 10, points_per_pound_spent: 100 }

/** Typo guard, mirrored by the checks on the loyalty_rates table. */
export const MAX_LOYALTY_RATE = 10_000

const isRate = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_LOYALTY_RATE

export function validateLoyaltyRates(input: unknown): { ok: true; value: LoyaltyRates } | { ok: false; error: string } {
  const { points_per_pound_earned, points_per_pound_spent } = (input ?? {}) as Record<string, unknown>
  const rule = `must be a whole number from 1 to ${MAX_LOYALTY_RATE.toLocaleString('en-GB')}.`
  if (!isRate(points_per_pound_earned)) return { ok: false, error: `Points earned per £1 ${rule}` }
  if (!isRate(points_per_pound_spent)) return { ok: false, error: `Points deducted per £1 ${rule}` }
  return { ok: true, value: { points_per_pound_earned, points_per_pound_spent } }
}

/** Points an order earns, rounded down. Worked in pence so £1.10 is not 1.1000000000000001. */
export function pointsEarnedFor(subtotal: number, rates: LoyaltyRates, multiplier = 1): number {
  const pence = Math.round(subtotal * 100)
  return Math.floor((pence * rates.points_per_pound_earned * Math.round(multiplier * 100)) / 10_000)
}

/** Points charged for a money-off reward, rounded up. */
export function moneyOffPoints(value: number, rates: LoyaltyRates): number {
  return Math.ceil((Math.round(value * 100) * rates.points_per_pound_spent) / 100)
}

/**
 * What a reward costs now. Only a money-off ('flat') reward has a fixed value in pounds; the
 * others cost what staff typed in. Null means it cannot be redeemed.
 */
export function rewardPointsCost(
  reward: { discount_type: string; discount_value: number | string; points_cost: number | null },
  rates: LoyaltyRates,
): number | null {
  const cost = reward.discount_type === 'flat' ? moneyOffPoints(Number(reward.discount_value), rates) : reward.points_cost
  return cost && cost > 0 ? cost : null
}

const count = (points: number) => points.toLocaleString('en-GB', { maximumFractionDigits: 2 })

/** "10 points per £1", at a tier's multiplier. */
export function earnRateLabel(rates: LoyaltyRates, multiplier = 1): string {
  const points = Math.round(rates.points_per_pound_earned * multiplier * 100) / 100
  return `${count(points)} ${points === 1 ? 'point' : 'points'} per £1`
}

/** The line customers see about both rates. */
export function customerRatesCopy(rates: LoyaltyRates, multiplier = 1): string {
  const spent = rates.points_per_pound_spent
  return `You earn ${earnRateLabel(rates, multiplier)}. Money-off rewards cost ${count(spent)} ${spent === 1 ? 'point' : 'points'} per £1 off.`
}
