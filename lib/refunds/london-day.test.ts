import { describe, it, expect } from 'vitest'
import { londonMidnight } from './london-day'

describe('londonMidnight', () => {
  it('GMT: midnight is 00:00Z', () => {
    expect(londonMidnight(new Date('2025-12-10T15:00:00Z')).toISOString()).toBe('2025-12-10T00:00:00.000Z')
  })
  it('BST: midnight is 23:00Z the day before', () => {
    expect(londonMidnight(new Date('2025-07-04T08:00:00Z')).toISOString()).toBe('2025-07-03T23:00:00.000Z')
  })
  it('BST just after UK midnight counts as the new day', () => {
    expect(londonMidnight(new Date('2025-07-04T23:30:00Z')).toISOString()).toBe('2025-07-04T23:00:00.000Z')
  })
})
