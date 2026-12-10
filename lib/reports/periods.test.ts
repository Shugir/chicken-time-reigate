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

import { bucketKeys, bucketLabel, bucketOf, londonYmd, mondayOf, resolveHubPeriod, taxYearLabel, taxYearRange, defaultHubPeriod } from './periods'

describe('Europe/London bucketing across clock changes', () => {
  it('a late-night BST order belongs to the London day, not the UTC day', () => {
    expect(londonYmd('2026-07-14T23:30:00Z')).toBe('2026-07-15')
    expect(londonYmd('2026-07-14T22:59:59Z')).toBe('2026-07-14')
  })
  it('in GMT, UTC and London agree', () => {
    expect(londonYmd('2026-12-14T23:30:00Z')).toBe('2026-12-14')
  })
  it('spring forward (29 Mar 2026, 01:00 UTC) and fall back (25 Oct 2026, 01:00 UTC)', () => {
    expect(londonYmd('2026-03-28T23:59:00Z')).toBe('2026-03-28') // still GMT
    expect(londonYmd('2026-03-29T23:30:00Z')).toBe('2026-03-30') // now BST
    expect(londonYmd('2026-10-24T23:30:00Z')).toBe('2026-10-25') // still BST
    expect(londonYmd('2026-10-25T23:30:00Z')).toBe('2026-10-25') // back to GMT
    expect(londonDayStartIso('2026-03-29')).toBe('2026-03-29T00:00:00.000Z')
    expect(londonDayStartIso('2026-03-30')).toBe('2026-03-29T23:00:00.000Z')
    expect(londonDayStartIso('2026-10-25')).toBe('2026-10-24T23:00:00.000Z')
    expect(londonDayStartIso('2026-10-26')).toBe('2026-10-26T00:00:00.000Z')
  })
})

describe('buckets', () => {
  it('UK weeks run Monday to Sunday', () => {
    expect(mondayOf('2026-12-07')).toBe('2026-12-07') // Monday
    expect(mondayOf('2026-12-13')).toBe('2026-12-07') // Sunday
    expect(mondayOf('2027-01-01')).toBe('2026-12-28')
  })
  it('keys every period in range, empty ones included', () => {
    expect(bucketKeys({ from: '2026-12-01', to: '2026-12-03' }, 'day')).toEqual(['2026-12-01', '2026-12-02', '2026-12-03'])
    expect(bucketKeys({ from: '2026-12-01', to: '2026-12-15' }, 'week')).toEqual(['2026-11-30', '2026-12-07', '2026-12-14'])
    expect(bucketKeys({ from: '2026-04-06', to: '2027-04-05' }, 'month')).toHaveLength(13)
    expect(bucketKeys({ from: '2026-11-01', to: '2027-02-01' }, 'year')).toEqual(['2026', '2027'])
    expect(bucketOf('2026-12-31', 'month')).toBe('2026-12')
  })
  it('labels', () => {
    expect(bucketLabel('2026-12-07', 'week')).toBe('w/c 7 Dec 2026')
    expect(bucketLabel('2026-04', 'month')).toBe('Apr 2026')
  })
})

describe('tax years and the hub period control', () => {
  it('2026/27 is 6 April 2026 to 5 April 2027', () => {
    expect(taxYearRange(2026)).toEqual({ from: '2026-04-06', to: '2027-04-05' })
    expect(taxYearLabel(2026)).toBe('2026/27')
    expect(taxYearLabel(2099)).toBe('2099/00')
  })
  it('resolves each preset to a range and breakdown', () => {
    const p = { ...defaultHubPeriod(new Date('2026-12-10T12:00:00Z')) }
    expect(p.taxYear).toBe(2026)
    expect(resolveHubPeriod({ ...p, preset: 'day', day: '2026-12-09' })).toEqual({ from: '2026-12-09', to: '2026-12-09', bucket: 'day' })
    expect(resolveHubPeriod({ ...p, preset: 'weekly' })).toEqual({ from: '2026-12-01', to: '2026-12-31', bucket: 'week' })
    expect(resolveHubPeriod({ ...p, preset: 'annual', year: 2025 })).toEqual({ from: '2025-01-01', to: '2025-12-31', bucket: 'month' })
    expect(resolveHubPeriod({ ...p, preset: 'tax_year', taxYear: 2025 })).toEqual({ from: '2025-04-06', to: '2026-04-05', bucket: 'month' })
    expect(resolveHubPeriod({ ...p, preset: 'custom', from: '2026-01-01', to: '2026-01-31' }).bucket).toBe('day')
    expect(resolveHubPeriod({ ...p, preset: 'custom', from: '2026-01-01', to: '2026-06-30' }).bucket).toBe('month')
  })
})
