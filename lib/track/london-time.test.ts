import { describe, it, expect } from 'vitest'
import { londonTime, londonDateTime } from './london-time'

describe('londonTime', () => {
  it('reads a BST instant as London wall-clock time, not UTC', () => {
    // 2026-07-01T00:30:00Z is 01:30 British Summer Time.
    expect(londonTime('2026-07-01T00:30:00.000Z')).toBe('01:30')
  })

  it('reads a GMT instant as London wall-clock time', () => {
    // 2026-01-15T12:05:00Z is 12:05 GMT.
    expect(londonTime('2026-01-15T12:05:00.000Z')).toBe('12:05')
  })

  it('pads single-digit hours and minutes', () => {
    expect(londonTime('2026-01-15T09:05:00.000Z')).toBe('09:05')
  })
})

describe('londonDateTime', () => {
  it('gives the date with the time', () => {
    expect(londonDateTime('2026-07-01T23:45:00.000Z')).toBe('02/07/2026 00:45')
  })
})
