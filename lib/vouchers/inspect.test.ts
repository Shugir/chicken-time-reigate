import { describe, expect, it } from 'vitest'
import { liveStatus, type InspectedVoucher, type Redemption } from './inspect'

const now = Date.parse('2026-12-22T12:00:00Z')
const at = (hours: number) => new Date(now + hours * 3_600_000).toISOString()
const hold = (hours: number) => ({ state: 'reserved', reserved_until: at(hours) }) as Redemption
const status = (over: Partial<InspectedVoucher>) => liveStatus({
  status: 'active', max_uses: 1, uses_count: 0, valid_from: at(-24), expires_at: at(24), voucher_redemptions: [], ...over,
} as InspectedVoucher, now)

describe('liveStatus', () => {
  it('says what is true now, not just what is stored', () => {
    expect(status({})).toBe('active')
    expect(status({ status: 'paused' })).toBe('paused')
    expect(status({ status: 'revoked', uses_count: 1 })).toBe('revoked')
    expect(status({ uses_count: 1 })).toBe('used')
    expect(status({ expires_at: at(-1) })).toBe('expired')
    expect(status({ valid_from: at(1) })).toBe('upcoming')
  })
  it('counts only holds that can still be paid for', () => {
    expect(status({ voucher_redemptions: [hold(0.5)] })).toBe('in_checkout')
    expect(status({ voucher_redemptions: [hold(-0.5)] })).toBe('active')
    expect(status({ max_uses: 2, voucher_redemptions: [hold(0.5)] })).toBe('active')
  })
})
