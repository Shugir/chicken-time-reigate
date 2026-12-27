import { describe, expect, it } from 'vitest'
import {
  checkCustomerChanges, customersCsv, describeAction, directoryArgs, receiptsLink, searchTerms, staffAccountError, type CustomerRow,
} from './console'

const TIER = '3f3e1f42-1efe-49c6-ae34-3ff302cb10c7'

describe('searchTerms', () => {
  it('always looks in names and emails', () => {
    expect(searchTerms('  Jo   Smith ')).toEqual({ p_text: 'Jo Smith' })
    expect(searchTerms('')).toEqual({})
    expect(searchTerms(undefined)).toEqual({})
  })
  it.each(['07700 900123', '+44 7700 900123', '0044 7700-900123', '(07700) 900123'])('reads %s as one phone number', (q) => {
    expect(searchTerms(q).p_phone).toBe('7700900123')
  })
  it('leaves a very short number alone', () => {
    expect(searchTerms('077').p_phone).toBeUndefined()
  })
  it.each([['rh2 9ae', 'RH29AE'], ['RH2', 'RH2'], ['rh2 9', 'RH29'], ['sw1a1aa', 'SW1A1AA']])('reads %s as a postcode', (q, code) => {
    expect(searchTerms(q).p_postcode).toBe(code)
  })
  it.each(['smith', 'jo@x.test', '07700'])('does not read %s as a postcode', (q) => {
    expect(searchTerms(q).p_postcode).toBeUndefined()
  })
  it('reads an order reference, with or without the #, and a whole order id', () => {
    expect(searchTerms('#e470a1').p_ref).toBe('E470A1')
    expect(searchTerms('E470A1').p_ref).toBe('E470A1')
    expect(searchTerms('#e470').p_ref).toBeUndefined()
    expect(searchTerms(TIER.toUpperCase()).p_order_id).toBe(TIER)
  })
})

describe('directoryArgs', () => {
  it('falls back to everyone, latest order first', () => {
    expect(directoryArgs({ orders: 'x', tier: 'x', marketing: 4, status: null, sort: 'drop table' }))
      .toEqual({ p_orders: 'all', p_tier: null, p_marketing: 'all', p_status: 'all', p_sort: 'recent' })
  })
  it('passes on what it knows', () => {
    expect(directoryArgs({ q: 'jo', orders: 'vip', tier: TIER, marketing: 'unsubscribed', status: 'suspended', sort: 'spend' }))
      .toEqual({ p_text: 'jo', p_orders: 'vip', p_tier: TIER, p_marketing: 'unsubscribed', p_status: 'suspended', p_sort: 'spend' })
  })
})

describe('checkCustomerChanges', () => {
  const changes = (body: Record<string, unknown>) => {
    const checked = checkCustomerChanges(body)
    return checked.ok ? checked.changes : checked.error
  }
  it('tidies contact details, and clears a blank one', () => {
    expect(changes({ full_name: '  Jo   Smith ', phone: ' 07700 900123 ' })).toEqual({ full_name: 'Jo Smith', phone: '07700 900123' })
    expect(changes({ full_name: ' ', phone: '' })).toEqual({ full_name: null, phone: null })
  })
  it('keeps the lines of a note', () => {
    expect(changes({ internal_notes: ' one\n\ntwo ' })).toEqual({ internal_notes: 'one\n\ntwo' })
    expect(changes({ internal_notes: '' })).toEqual({ internal_notes: null })
  })
  it('wants a reason to suspend, not to reactivate', () => {
    expect(changes({ is_suspended: true })).toMatch(/reason/)
    expect(checkCustomerChanges({ is_suspended: true, reason: ' Chargeback ' })).toEqual({ ok: true, changes: { is_suspended: true }, reason: 'Chargeback' })
    expect(changes({ is_suspended: false })).toEqual({ is_suspended: false })
  })
  it('takes a tier id or auto', () => {
    expect(changes({ tier: TIER })).toEqual({ tier: TIER })
    expect(changes({ tier: 'auto' })).toEqual({ tier: 'auto' })
  })
  it.each([
    [{ full_name: 5 }], [{ full_name: 'x'.repeat(101) }], [{ phone: '12' }], [{ phone: 7 }], [{ internal_notes: 'x'.repeat(2001) }],
    [{ is_suspended: 'yes' }], [{ tier: 'Gold' }], [{ tier: null }], [{}], [{ loyalty_points: 999, id: TIER, tier_is_manual: true }],
  ])('refuses %j', (body) => {
    expect(checkCustomerChanges(body).ok).toBe(false)
  })
})

describe('staffAccountError', () => {
  it('leaves customers to anyone with the page, staff to owners and admins, owners to owners', () => {
    expect(staffAccountError('staff', null)).toBeNull()
    expect(staffAccountError('manager', 'kitchen')).toMatch(/owner or admin/)
    expect(staffAccountError('admin', 'manager')).toBeNull()
    expect(staffAccountError('admin', 'owner')).toMatch(/Only an owner/)
    expect(staffAccountError('owner', 'owner')).toBeNull()
  })
})

const row: CustomerRow = {
  id: 'u1', email: 'jo@x.test', full_name: '=HYPERLINK("x")', phone: '+447700900123', joined_at: '2026-06-30T23:30:00Z',
  is_suspended: true, staff_role: null, loyalty_points: 40, lifetime_points: 90, tier_id: TIER, tier_name: 'Gold', tier_is_manual: false,
  marketing: 'opted_in', orders: 6, spend_pence: 12345, last_order_at: null, active_vouchers: 2,
}

describe('customersCsv', () => {
  const [head, line, ...rest] = customersCsv([row]).split('\r\n')
  it('has a heading and one line each', () => {
    expect(head.startsWith('\uFEFFName,Email,Phone')).toBe(true)
    expect(head.split(',')).toHaveLength(14)
    expect(rest).toEqual([''])
  })
  it('cannot run as a formula, and gives money, UK dates and words', () => {
    expect(line).not.toMatch(/(^|,)"?[=+]/)
    expect(line).toContain('123.45')
    expect(line).toContain('01/07/2026')
    expect(line).toContain('Suspended')
    expect(line).toContain('Opted in')
  })
})

describe('describeAction', () => {
  const tiers = [{ id: TIER, name: 'Gold' }]
  const change = (key: string, from: unknown, to: unknown) => ({ changes: { [key]: { from, to } } })
  it('says what changed in words', () => {
    expect(describeAction('profile', change('phone', null, '07700 900123'), tiers)).toBe('Phone: none to 07700 900123')
    expect(describeAction('profile', change('internal_notes', 'a', 'b'), tiers)).toBe('Staff notes changed')
    expect(describeAction('suspended', { reason: 'Chargeback', ...change('is_suspended', false, true) }, tiers)).toBe('Suspended. Reason: Chargeback')
    expect(describeAction('reactivated', change('is_suspended', true, false), tiers)).toBe('Reactivated')
    expect(describeAction('tier', { changes: { current_tier_id: { from: null, to: TIER }, tier_is_manual: { from: false, to: true } } }, tiers)).toBe('Tier: none to Gold, set by hand')
    expect(describeAction('tier', change('tier_is_manual', true, false), tiers)).toBe('Tier follows points again')
    expect(describeAction('points', { points: -20, reason: 'Mistake', balance: 5 }, tiers)).toBe('20 points removed. Reason: Mistake')
    expect(describeAction('password_reset', {}, tiers)).toBe('Password reset email requested')
    expect(describeAction('address_deleted', { from: '1 High St, RH2 9AE' }, tiers)).toBe('Address deleted: 1 High St, RH2 9AE')
    expect(describeAction('address_changed', { from: '1 High St', to: '2 High St' }, tiers)).toBe('Address changed: 1 High St to 2 High St')
  })
  it('survives an action it does not know', () => {
    expect(describeAction('something_new', {}, tiers)).toBe('something new')
  })
})

it('links to one order on the receipts page, by its London day', () => {
  expect(receiptsLink({ id: 'o1', created_at: '2026-06-30T23:30:00Z' })).toBe('/admin/receipts?q=o1&date_from=2026-07-01&date_to=2026-07-01')
})
