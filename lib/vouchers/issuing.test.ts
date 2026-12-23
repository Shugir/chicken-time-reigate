import { describe, expect, it } from 'vitest'
import { batchCsv, checkIssueRequest, type ExportRow } from './issuing'
import { validityWindow } from './booklet'

const ID = '11111111-1111-4111-8111-111111111111'
const now = new Date('2026-12-22T20:00:00Z')
const base = {
  id: ID, name: 'Winter', source: { type: 'campaign', id: ID }, target: { type: 'segment', segment: 'vip_5' },
  delivery: 'email', validFrom: '2026-12-22', validUntil: '2027-01-31',
}
const error = (over: Record<string, unknown>) => {
  const r = checkIssueRequest({ ...base, ...over }, now)
  return r.ok ? null : r.error
}

describe('checkIssueRequest', () => {
  it('accepts a customer, a segment and a print run', () => {
    expect(error({})).toBeNull()
    expect(error({ target: { type: 'customer', userId: ID }, delivery: 'wallet' })).toBeNull()
    expect(error({ target: { type: 'print', quantity: 250, maxUses: 1 }, delivery: 'print' })).toBeNull()
  })

  it.each([
    [{ id: 'x' }, /not valid/], [{ name: '' }, /name/], [{ source: { type: 'deal', id: ID } }, /campaign/], [{ source: { type: 'booklet', id: 'x' } }, /booklet/],
    [{ source: { type: 'booklet', id: ID }, validFrom: '2026-12-21' }, /in the past/], [{ source: { type: 'booklet', id: ID }, validFrom: '' }, /first day/],
    [{ target: { type: 'segment', segment: "all' or 1=1" } }, /group/], [{ target: null }, /who/],
    [{ target: { type: 'print', quantity: 5001, maxUses: 1 }, delivery: 'print' }, /5,000/],
    [{ target: { type: 'print', quantity: 5, maxUses: 1 }, delivery: 'email' }, /no owner/], [{ delivery: 'print' }, /no owner/],
    [{ validUntil: '2026-12-21', validFrom: '2026-12-01' }, /past/], [{ validFrom: '2027-02-01' }, /before the first/],
    [{ validUntil: '2026-02-30' }, /first and last day/], [{ validUntil: '2030-01-01' }, /two years/],
  ])('refuses %j', (over, message) => expect(error(over)).toMatch(message))
})

describe('issuing a booklet', () => {
  it('needs only a first day: its vouchers set their own last days', () => {
    const r = checkIssueRequest({ ...base, source: { type: 'booklet', id: ID }, validUntil: undefined }, now)
    expect(r).toMatchObject({ ok: true, value: { source: { type: 'booklet', id: ID }, validFrom: '2026-12-22', validUntil: null } })
  })
})

describe('validityWindow', () => {
  it('covers whole London days, across the clock change', () => {
    expect(validityWindow('2027-03-27', '2027-03-28')).toEqual({ validFrom: '2027-03-27T00:00:00.000Z', expiresAt: '2027-03-28T22:59:59.000Z' })
  })
})

describe('batchCsv', () => {
  const row: ExportRow = {
    code: '000000000018', offer: 'Winter', title: '£5 OFF', status: 'active', uses: 0, max_uses: 1,
    valid_from: '2026-12-22T00:00:00Z', expires_at: '2027-01-31T23:59:59Z', customer_name: 'Jane "JJ" Smith', customer_email: 'jane@example.com',
  }
  it('writes one hyphenated code per line, with UK dates', () => {
    const [head, line, ...rest] = batchCsv([row]).split('\r\n')
    expect(head).toContain('Code,Campaign')
    expect(line).toBe('0000-0000-0018,Winter,£5 OFF,active,0,1,22/12/2026,31/01/2027,"Jane ""JJ"" Smith",jane@example.com')
    expect(rest).toEqual([])
  })

  it.each(['=', '+', '-', '@', '\t', '\r'])('defuses a customer name starting with %j', (c) => {
    const line = batchCsv([{ ...row, customer_name: `${c}HYPERLINK(1)`, offer: `${c}x`, customer_email: null }]).slice(1)
    expect(line).toContain(`'${c}HYPERLINK(1)`)
    expect(line).toContain(`'${c}x`)
  })
})
