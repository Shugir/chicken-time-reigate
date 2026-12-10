import { openShiftAt, type BusinessHours, type Holiday } from '@/lib/store-status'

export interface ScheduleSlot {
  label: string  // "HH:MM" in Europe/London
  value: string  // UTC ISO string sent to API
}

const SLOT_MS = 15 * 60 * 1000
const MIN_LEAD_MS = 30 * 60 * 1000

/**
 * 15-min slots from [now + 30 min, rounded up], covering the next open shift
 * within 24 hours. Overnight shifts run past midnight; a holiday has no slots.
 */
export function generateScheduleSlots(
  now: Date,
  hours: BusinessHours,
  holidays?: Holiday[] | null,
): ScheduleSlot[] {
  const slots: ScheduleSlot[] = []
  const start = Math.ceil((now.getTime() + MIN_LEAD_MS) / SLOT_MS) * SLOT_MS
  for (let t = start; t < start + 24 * 60 * 60 * 1000; t += SLOT_MS) {
    const at = new Date(t)
    if (openShiftAt(hours, at, holidays)) {
      slots.push({
        label: at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' }),
        value: at.toISOString(),
      })
    } else if (slots.length > 0) {
      break
    }
  }
  return slots
}

/** True if scheduled_for is more than 30 min from now (KDS future queue). */
export function isInFutureQueue(scheduledFor: string | null, now: Date): boolean {
  if (!scheduledFor) return false
  return new Date(scheduledFor).getTime() > now.getTime() + 30 * 60 * 1000
}

/**
 * Server-side validation for a UTC ISO scheduled_for string: valid, at least
 * 30 min and at most 7 days ahead, and inside an open shift (Europe/London).
 * With no hours configured there is no hours restriction, as for ASAP orders.
 */
export function validateScheduledFor(
  isoUtc: string,
  now: Date = new Date(),
  hours: BusinessHours | null = null,
  holidays?: Holiday[] | null,
): { valid: boolean; error?: string } {
  const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/
  if (!ISO_RE.test(isoUtc)) {
    return { valid: false, error: 'Invalid scheduled time' }
  }

  const scheduled = new Date(isoUtc)

  if (scheduled <= now) {
    return { valid: false, error: 'Scheduled time must be in the future' }
  }

  if (scheduled.getTime() < now.getTime() + MIN_LEAD_MS) {
    return { valid: false, error: 'Scheduled time must be at least 30 minutes from now' }
  }

  if (scheduled.getTime() > now.getTime() + 7 * 24 * 60 * 60 * 1000) {
    return { valid: false, error: 'Cannot schedule more than 7 days in advance' }
  }

  if (hours && !openShiftAt(hours, scheduled, holidays)) {
    return { valid: false, error: 'The shop is closed at that time. Please pick another time.' }
  }

  return { valid: true }
}
