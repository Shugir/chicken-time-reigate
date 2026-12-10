import { describe, it, expect } from 'vitest'
import { isYmd, londonDayStartIso, londonToday, nextYmd, presetRange } from './periods'

describe('presetRange', () => {
  it('this month and last month, including January rollback and leap years', () => {
    expect(presetRange('this_month', new Date('2026-12-10T12:00:00Z'))).toEqual({ from: '2026-12-01', to: '2026-12-31' })
    expect(presetRange('last_month', new Date('2027-01-15T12:00:00Z'))).toEqual({ from: '2026-12-01', to: '2026-12-31' })
    expect(presetRange('last_month', new Date('2028-03-02T12:00:00Z'))).toEqual({ from: '2028-02-01', to: '2028-02-29' })
  })

  it('UK tax year runs 6 April to 5 April', () => {
    expect(presetRange('tax_year', new Date('2026-12-10T12:00:00Z'))).toEqual({ from: '2026-04-06', to: '2027-04-05' })
    expect(presetRange('tax_year', new Date('2027-04-05T12:00:00Z'))).toEqual({ from: '2026-04-06', to: '2027-04-05' })
    expect(presetRange('tax_year', new Date('2027-04-06T12:00:00Z'))).toEqual({ from: '2027-04-06', to: '2028-04-05' })
  })

  it('uses the London date, not UTC', () => {
    // 23:30 UTC on 31 May is 00:30 on 1 June in London (BST).
    expect(londonToday(new Date('2026-05-31T23:30:00Z'))).toBe('2026-06-01')
    expect(presetRange('this_month', new Date('2026-05-31T23:30:00Z')).from).toBe('2026-06-01')
  })
})

describe('day boundaries', () => {
  it('London midnight in GMT and BST', () => {
    expect(londonDayStartIso('2026-12-01')).toBe('2026-12-01T00:00:00.000Z')
    expect(londonDayStartIso('2026-07-01')).toBe('2026-06-30T23:00:00.000Z')
  })
  it('nextYmd crosses months and years', () => {
    expect(nextYmd('2026-12-31')).toBe('2027-01-01')
    expect(nextYmd('2028-02-28')).toBe('2028-02-29')
  })
  it('isYmd only accepts real dates', () => {
    expect(isYmd('2026-02-28')).toBe(true)
    expect(isYmd('2026-02-30')).toBe(false)
    expect(isYmd('26-2-1')).toBe(false)
    expect(isYmd(20260201)).toBe(false)
  })
})
