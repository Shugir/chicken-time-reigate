import { describe, expect, it } from 'vitest'
import { benefitLabel, targetLabel, groupWallet, isExpiringSoon, orderPathFor, type WalletRow } from './wallet'

const NOW = Date.parse('2026-12-22T12:00:00Z')
const campaign: WalletRow['voucher_campaigns'] = {
  customer_title: '£5 OFF', customer_subtitle: null, offer_type: 'fixed_cart', discount_pence: 500, discount_percent: null,
  min_order_pence: 1500, applicable_deal_ids: [], applicable_item_ids: [], order_channel: 'all',
}
const row = (id: string, over: Partial<WalletRow> = {}): WalletRow => ({
  id, code: '000000000018', status: 'active', valid_from: '2026-12-01T00:00:00Z', expires_at: '2027-01-31T00:00:00Z',
  max_uses: 1, uses_count: 0, voucher_campaigns: campaign, ...over,
})
const ids = (list: { id: string }[]) => list.map((v) => v.id)

describe('groupWallet', () => {
  it('puts each voucher in exactly one list', () => {
    const wallet = groupWallet([
      row('ok'), row('later', { valid_from: '2027-01-05T00:00:00Z' }), row('old', { expires_at: '2026-12-22T12:00:00Z' }), row('spent', { uses_count: 1 }),
    ], NOW)
    expect(ids(wallet.available)).toEqual(['ok'])
    expect(ids(wallet.upcoming)).toEqual(['later'])
    expect(ids(wallet.expired)).toEqual(['old'])
    expect(ids(wallet.used)).toEqual(['spent'])
  })

  it('calls a spent voucher used even after it expires or is withdrawn', () => {
    const wallet = groupWallet([row('a', { uses_count: 1, expires_at: '2026-01-01T00:00:00Z' }), row('b', { uses_count: 1, status: 'revoked' })], NOW)
    expect(wallet.used).toHaveLength(2)
    expect(wallet.expired).toEqual([])
  })

  it('leaves out paused and revoked vouchers', () => {
    const wallet = groupWallet([row('p', { status: 'paused' }), row('r', { status: 'revoked' })], NOW)
    expect(Object.values(wallet).flat()).toEqual([])
  })

  it('keeps a part-used voucher available with the uses left', () => {
    expect(groupWallet([row('a', { max_uses: 3, uses_count: 1 })], NOW).available[0]).toMatchObject({ usesRemaining: 2, maxUses: 3 })
  })

  it('lists the soonest to expire, and the soonest to unlock, first', () => {
    const wallet = groupWallet([
      row('late'), row('soon', { expires_at: '2026-12-24T00:00:00Z' }),
      row('u2', { valid_from: '2027-01-12T00:00:00Z', expires_at: '2027-01-20T00:00:00Z' }), row('u1', { valid_from: '2027-01-05T00:00:00Z' }),
    ], NOW)
    expect(ids(wallet.available)).toEqual(['soon', 'late'])
    expect(ids(wallet.upcoming)).toEqual(['u1', 'u2'])
  })
})

describe('ticket details', () => {
  it('names the benefit', () => {
    const label = (over: Partial<typeof campaign>) => benefitLabel({ ...campaign, ...over })
    expect(label({})).toBe('£5 off')
    expect(label({ discount_pence: 250 })).toBe('£2.50 off')
    expect(label({ offer_type: 'percent_cart', discount_percent: 20 })).toBe('20% off')
    expect(label({ offer_type: 'free_delivery' })).toBe('free delivery')
  })

  it('says what it is limited to', () => {
    const label = (over: Partial<typeof campaign>) => targetLabel({ ...campaign, ...over })
    expect(label({})).toBe('')
    expect(label({ applicable_deal_ids: ['d'] })).toBe('Selected deals only')
    expect(label({ applicable_item_ids: ['i'] })).toBe('Selected items only')
    expect(label({ offer_type: 'free_item', applicable_item_ids: ['i'] })).toBe('')
    expect(label({ offer_type: 'free_item', applicable_deal_ids: ['d'], applicable_item_ids: ['i'] })).toBe('With selected deals')
  })

  it('warns from 48 hours out', () => {
    expect(isExpiringSoon({ expiresAt: '2026-12-24T12:00:00Z' }, NOW)).toBe(true)
    expect(isExpiringSoon({ expiresAt: '2026-12-24T12:00:01Z' }, NOW)).toBe(false)
  })

  it('sends a deal voucher to its deal and the rest to the menu', () => {
    expect(orderPathFor({ dealIds: ['d1'] })).toBe('/deals/d1')
    expect(orderPathFor({ dealIds: ['d1', 'd2'] })).toBe('/deals')
    expect(orderPathFor({ dealIds: [] })).toBe('/order')
  })
})
