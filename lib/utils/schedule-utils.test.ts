import { describe, it, expect } from 'vitest'
import {
  generateScheduleSlots,
  isInFutureQueue,
  validateScheduledFor,
} from './schedule-utils'
import { DAYS, type BusinessHours, type DayHours } from '@/lib/store-status'

// ── generateScheduleSlots ─────────────────────────────────────────────────────

const d = (open: string, close: string, enabled = true): DayHours => ({ enabled, open, close })
const week = (h: DayHours): BusinessHours =>
  Object.fromEntries(DAYS.map((k) => [k, { ...h }])) as BusinessHours
const HOURS = week(d('11:00', '22:00'))
/** Fri–Sat close at 01:00 the next morning, the real shop. */
const LATE: BusinessHours = { ...HOURS, friday: d('11:00', '01:00'), saturday: d('11:00', '01:00'), sunday: d('12:00', '22:00') }
const ukTime = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' })

describe('generateScheduleSlots', () => {
  // 2026-06-09 is a Tuesday in BST (UTC+1).
  it('starts at least 30 minutes from now, on a 15-minute boundary', () => {
    const now = new Date('2026-06-09T12:17:00Z') // 13:17 BST
    const slots = generateScheduleSlots(now, HOURS)
    expect(new Date(slots[0].value).getTime()).toBeGreaterThanOrEqual(now.getTime() + 30 * 60 * 1000)
    expect(slots[0].label).toBe('14:00')
  })

  it('slots are exactly 15 minutes apart and stop before close', () => {
    const slots = generateScheduleSlots(new Date('2026-06-09T12:00:00Z'), HOURS)
    for (let i = 1; i < slots.length; i++) {
      expect(new Date(slots[i].value).getTime() - new Date(slots[i - 1].value).getTime()).toBe(15 * 60 * 1000)
    }
    expect(slots.at(-1)?.label).toBe('21:45')
  })

  it('never offers a time before opening', () => {
    const slots = generateScheduleSlots(new Date('2026-06-09T06:00:00Z'), HOURS) // 07:00 BST
    expect(slots[0].label).toBe('11:00')
  })

  it('rolls to the next morning when past closing time', () => {
    const slots = generateScheduleSlots(new Date('2026-06-09T21:30:00Z'), HOURS) // 22:30 BST
    expect(slots[0].label).toBe('11:00')
    expect(slots[0].value.startsWith('2026-06-10')).toBe(true)
  })

  it('runs past midnight on an overnight shift', () => {
    // Friday 12 June 2026, 22:30 BST
    const slots = generateScheduleSlots(new Date('2026-06-12T21:30:00Z'), LATE)
    expect(slots[0].label).toBe('23:00')
    expect(slots.at(-1)?.label).toBe('00:45')
  })

  it('offers no slots on a holiday or a closed day', () => {
    const now = new Date('2026-06-09T09:00:00Z')
    expect(generateScheduleSlots(now, HOURS, [{ date: '2026-06-09' }])
      .every((s) => !s.value.startsWith('2026-06-09'))).toBe(true)
    expect(generateScheduleSlots(now, week(d('11:00', '22:00', false)))).toEqual([])
  })

  it('labels are UK time', () => {
    const slots = generateScheduleSlots(new Date('2026-12-10T12:00:00Z'), HOURS) // GMT
    expect(ukTime(slots[0].value)).toBe(slots[0].label)
    expect(slots[0].label).toBe('12:30')
  })
})

// ── isInFutureQueue ───────────────────────────────────────────────────────────

describe('isInFutureQueue', () => {
  const now = new Date('2026-06-09T14:00:00Z')

  it('returns false for ASAP order (null scheduled_for)', () => {
    expect(isInFutureQueue(null, now)).toBe(false)
  })

  it('returns true when scheduled_for is > 30 min away', () => {
    const future = new Date(now.getTime() + 60 * 60 * 1000).toISOString() // +1h
    expect(isInFutureQueue(future, now)).toBe(true)
  })

  it('returns true when scheduled_for is exactly 31 min away', () => {
    const future = new Date(now.getTime() + 31 * 60 * 1000).toISOString()
    expect(isInFutureQueue(future, now)).toBe(true)
  })

  it('returns false when scheduled_for is exactly 30 min away', () => {
    const edge = new Date(now.getTime() + 30 * 60 * 1000).toISOString()
    expect(isInFutureQueue(edge, now)).toBe(false)
  })

  it('returns false when scheduled_for is < 30 min away', () => {
    const soon = new Date(now.getTime() + 15 * 60 * 1000).toISOString()
    expect(isInFutureQueue(soon, now)).toBe(false)
  })

  it('returns false for past scheduled_for', () => {
    const past = new Date(now.getTime() - 10 * 60 * 1000).toISOString()
    expect(isInFutureQueue(past, now)).toBe(false)
  })
})

// ── validateScheduledFor ──────────────────────────────────────────────────────

describe('validateScheduledFor', () => {
  // Fixed "now" in UTC: 2026-06-09 12:00 UTC = 13:00 BST
  const now = new Date('2026-06-09T12:00:00Z')

  it('rejects invalid date strings', () => {
    const { valid, error } = validateScheduledFor('not-a-date', now)
    expect(valid).toBe(false)
    expect(error).toMatch(/invalid/i)
  })

  it('rejects times in the past', () => {
    const past = new Date(now.getTime() - 60 * 1000).toISOString()
    const { valid, error } = validateScheduledFor(past, now)
    expect(valid).toBe(false)
    expect(error).toMatch(/future/i)
  })

  it('rejects time equal to now', () => {
    const { valid } = validateScheduledFor(now.toISOString(), now)
    expect(valid).toBe(false)
  })

  it('accepts a valid future time within business hours', () => {
    // 15:00 UTC = 16:00 BST → within 11:00-22:00 range
    const future = new Date('2026-06-09T15:00:00Z').toISOString()
    const { valid } = validateScheduledFor(future, now, HOURS)
    expect(valid).toBe(true)
  })

  it('rejects times before store opening hours in UK time', () => {
    // earlyNow = 05:00 UTC = 06:00 BST; tooEarly = 08:00 UTC = 09:00 BST → before 11:00
    const earlyNow = new Date('2026-06-09T05:00:00Z')
    const tooEarly = new Date('2026-06-09T08:00:00Z').toISOString()
    const { valid, error } = validateScheduledFor(tooEarly, earlyNow, HOURS)
    expect(valid).toBe(false)
    expect(error).toMatch(/closed at that time/i)
  })

  it('rejects times at or after store closing hours in UK time', () => {
    // 21:00 UTC = 22:00 BST → at close
    const atClose = new Date('2026-06-09T21:00:00Z').toISOString()
    const { valid, error } = validateScheduledFor(atClose, now, HOURS)
    expect(valid).toBe(false)
    expect(error).toMatch(/closed at that time/i)
  })

  it('rejects times past store closing hours in UK time', () => {
    // 22:00 UTC = 23:00 BST → past close
    const pastClose = new Date('2026-06-09T22:00:00Z').toISOString()
    const { valid, error } = validateScheduledFor(pastClose, now, HOURS)
    expect(valid).toBe(false)
    expect(error).toMatch(/closed at that time/i)
  })

  it('accepts time at exactly open hour in UK time', () => {
    // earlyNow = 05:00 UTC = 06:00 BST; atOpen = 10:00 UTC = 11:00 BST
    const earlyNow = new Date('2026-06-09T05:00:00Z')
    const atOpen = new Date('2026-06-09T10:00:00Z').toISOString()
    const { valid } = validateScheduledFor(atOpen, earlyNow, HOURS)
    expect(valid).toBe(true)
  })

  it('uses minute-precision for non-zero open minutes (e.g. 11:30)', () => {
    // earlyNow=05:00 UTC; scheduled=10:15 UTC=11:15 BST → before 11:30 open
    const earlyNow = new Date('2026-06-09T05:00:00Z')
    const before1130 = new Date('2026-06-09T10:15:00Z').toISOString()
    const { valid, error } = validateScheduledFor(before1130, earlyNow, week(d('11:30', '22:00')))
    expect(valid).toBe(false)
    expect(error).toMatch(/closed at that time/i)
  })

  it('rejects scheduled time less than 30 minutes from now', () => {
    // 15 min from now = within 30-min minimum
    const tooSoon = new Date(now.getTime() + 15 * 60 * 1000).toISOString()
    const { valid, error } = validateScheduledFor(tooSoon, now)
    expect(valid).toBe(false)
    expect(error).toMatch(/30 minutes/i)
  })

  it('rejects scheduled time more than 7 days in advance', () => {
    const tooFar = new Date(now.getTime() + 8 * 24 * 60 * 60 * 1000).toISOString()
    const { valid, error } = validateScheduledFor(tooFar, now)
    expect(valid).toBe(false)
    expect(error).toMatch(/7 days/i)
  })

  it('accepts 00:30 after a Friday overnight shift and refuses 01:00', () => {
    const friEvening = new Date('2026-06-12T20:00:00Z')
    // Sat 13 June 00:30 BST = Fri 23:30 UTC
    expect(validateScheduledFor('2026-06-12T23:30:00Z', friEvening, LATE).valid).toBe(true)
    expect(validateScheduledFor('2026-06-13T00:00:00Z', friEvening, LATE).valid).toBe(false)
  })

  it('refuses a holiday', () => {
    const r = validateScheduledFor('2026-06-09T15:00:00Z', now, HOURS, [{ date: '2026-06-09' }])
    expect(r.valid).toBe(false)
  })

  it('rejects non-Z ISO strings (no timezone suffix)', () => {
    const { valid, error } = validateScheduledFor('2026-06-09 15:00:00', now)
    expect(valid).toBe(false)
    expect(error).toMatch(/invalid/i)
  })
})
