import { describe, expect, it } from 'vitest'
import { checkCampaign, ruleSummary } from './campaign'

const DEAL = '11111111-1111-4111-8111-111111111111'
const ITEM = '22222222-2222-4222-8222-222222222222'
const base = {
  name: 'Autumn', customer_title: '£5 OFF', customer_subtitle: '', offer_type: 'fixed_cart', discount_pence: 500,
  discount_percent: null, max_discount_pence: null, min_order_pence: 1500, applicable_deal_ids: [], applicable_item_ids: [], free_item_id: null,
  order_channel: 'all', valid_days_of_week: [0, 1, 2, 3, 4, 5, 6], valid_time_start: null, valid_time_end: null,
  first_order_only: false, stackable: true, combines_with_codes: false, default_max_uses: 1,
}
const field = (over: Record<string, unknown>) => {
  const r = checkCampaign({ ...base, ...over })
  return r.ok ? null : r.field
}

describe('checkCampaign', () => {
  it('accepts each offer type with what it needs, and names the field that is missing', () => {
    expect(field({})).toBeNull()
    expect(field({ discount_pence: null })).toBe('discount_pence')
    expect(field({ offer_type: 'percent_cart', discount_percent: 12.5 })).toBeNull()
    expect(field({ offer_type: 'percent_cart' })).toBe('discount_percent')
    expect(field({ offer_type: 'deal_fixed', applicable_deal_ids: [DEAL] })).toBeNull()
    expect(field({ offer_type: 'deal_fixed' })).toBe('applicable_deal_ids')
    expect(field({ offer_type: 'deal_percent', discount_percent: 10, applicable_deal_ids: ['nope'] })).toBe('applicable_deal_ids')
    expect(field({ offer_type: 'deal_fixed', applicable_item_ids: [ITEM] })).toBeNull()
    expect(field({ offer_type: 'free_item', applicable_item_ids: [ITEM] })).toBeNull()
    expect(field({ offer_type: 'free_item' })).toBe('free_item_id')
    expect(field({ offer_type: 'free_delivery', order_channel: 'delivery' })).toBeNull()
    expect(field({ offer_type: 'free_delivery', order_channel: 'pickup' })).toBe('order_channel')
    expect(field({ offer_type: 'bogof' })).toBe('offer_type')
  })

  it.each([
    ['fixed_cart', {}], ['percent_cart', { discount_percent: 20 }], ['deal_fixed', {}], ['deal_percent', { discount_percent: 20 }],
    ['free_item', {}], ['free_delivery', { order_channel: 'delivery' }],
  ])('keeps the deals and items %s is for, each once, and refuses anything else', (offer_type, over) => {
    const r = checkCampaign({ ...base, ...over, offer_type, applicable_deal_ids: [DEAL, DEAL], applicable_item_ids: [ITEM] })
    expect(r.ok && r.value).toMatchObject({ applicable_deal_ids: [DEAL], applicable_item_ids: [ITEM] })
    expect(field({ ...over, offer_type, applicable_deal_ids: ['nope'], applicable_item_ids: [ITEM] })).toBe('applicable_deal_ids')
    expect(field({ ...over, offer_type, applicable_deal_ids: [DEAL], applicable_item_ids: ['nope'] })).toBe(offer_type === 'free_item' ? 'free_item_id' : 'applicable_item_ids')
  })

  it('keeps the first of several free items where the database can protect it, and takes the old single field', () => {
    const many = checkCampaign({ ...base, offer_type: 'free_item', applicable_item_ids: [ITEM, DEAL] })
    expect(many.ok && many.value).toMatchObject({ free_item_id: ITEM, applicable_item_ids: [ITEM, DEAL] })
    const old = checkCampaign({ ...base, offer_type: 'free_item', applicable_item_ids: undefined, free_item_id: ITEM })
    expect(old.ok && old.value).toMatchObject({ free_item_id: ITEM, applicable_item_ids: [ITEM] })
  })

  it('stacks with other vouchers unless told not to, and with codes only when told to', () => {
    const value = (over: Record<string, unknown>) => { const r = checkCampaign({ ...base, ...over }); return r.ok && [r.value.stackable, r.value.combines_with_codes] }
    expect(value({ stackable: undefined, combines_with_codes: undefined })).toEqual([true, false])
    expect(value({ stackable: false, combines_with_codes: true })).toEqual([false, true])
  })

  it.each([
    [{ name: ' ' }, 'name'], [{ customer_title: '' }, 'customer_title'], [{ discount_pence: 4.5 }, 'discount_pence'],
    [{ discount_pence: '500' }, 'discount_pence'], [{ min_order_pence: -1 }, 'min_order_pence'],
    [{ offer_type: 'percent_cart', discount_percent: 101 }, 'discount_percent'], [{ order_channel: 'collection' }, 'order_channel'],
    [{ valid_days_of_week: [] }, 'valid_days_of_week'], [{ valid_days_of_week: [7] }, 'valid_days_of_week'],
    [{ valid_time_start: '12:00' }, 'valid_time_start'], [{ valid_time_start: '12:00', valid_time_end: '12:00' }, 'valid_time_start'],
    [{ valid_time_start: '25:00', valid_time_end: '26:00' }, 'valid_time_start'], [{ default_max_uses: 0 }, 'default_max_uses'],
  ])('refuses %j', (over, expected) => expect(field(over)).toBe(expected))

  it('clears rules the chosen offer does not use, and ignores fields staff may not set here', () => {
    const r = checkCampaign({ ...base, discount_percent: 50, max_discount_pence: 100, free_item_id: DEAL, is_signup_offer: true, id: 'x' })
    expect(r.ok && r.value).toMatchObject({ discount_pence: 500, discount_percent: null, max_discount_pence: null, applicable_deal_ids: [], applicable_item_ids: [], free_item_id: null, customer_subtitle: null })
    expect(r.ok && Object.keys(r.value)).not.toEqual(expect.arrayContaining(['is_signup_offer']))
    expect(r.ok && Object.keys(r.value)).not.toEqual(expect.arrayContaining(['id']))
  })

  it('sums the rules up in UK wording', () => {
    const r = checkCampaign({ ...base, order_channel: 'pickup', valid_days_of_week: [2, 1, 0], valid_time_start: '12:00:00', valid_time_end: '17:00:00', first_order_only: true, default_max_uses: 3 })
    expect(r.ok && ruleSummary(r.value)).toBe('Min £15.00 · Collection only · Mon, Tue, Sun 12:00–17:00 · First order only · 3 uses per code')
    const limited = checkCampaign({ ...base, applicable_deal_ids: [DEAL], applicable_item_ids: [ITEM], stackable: false, combines_with_codes: true })
    expect(limited.ok && ruleSummary(limited.value)).toBe('Min £15.00 · Selected deals and items only · Not with other vouchers · Combines with promo codes')
  })
})
