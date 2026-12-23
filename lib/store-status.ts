import { ORDERING_PAUSED } from '@/lib/order-mode'

export const DAYS = [
  'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday',
] as const
export type DayKey = (typeof DAYS)[number]

export interface DayHours {
  enabled: boolean
  open:    string  // "HH:MM"
  close:   string  // "HH:MM"; earlier than open means it closes after midnight
}

export type BusinessHours = Record<DayKey, DayHours>

export interface Holiday {
  date: string   // "YYYY-MM-DD"
  note?: string
}

export interface StoreStatusResult {
  isOpen:      boolean
  reason:      string
  closedUntil: string | null
  /** Closing time of the shift serving now ("01:00" after midnight on a late night). */
  openUntil:   string | null
}

const TZ = 'Europe/London'
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/

export function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + m
}

/** A day whose close is earlier than its open (01:00, or 00:00 midnight) runs into the next morning. */
export function isOvernight(h: DayHours): boolean {
  return toMinutes(h.close) < toMinutes(h.open)
}

/** Weekday, date and minutes past midnight in UK time. */
export function ukClock(at: Date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TZ, weekday: 'long', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(at)
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? ''
  return {
    weekday: get('weekday').toLowerCase() as DayKey,
    dateStr: `${get('year')}-${get('month')}-${get('day')}`,
    minutes: Number(get('hour')) * 60 + Number(get('minute')),
  }
}

function dayBefore(dateStr: string): string {
  const d = new Date(`${dateStr}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10)
}

/**
 * The shift serving `at`, or null when the shop is shut. After midnight,
 * yesterday's overnight shift is checked first; a holiday closes its whole shift.
 */
export function openShiftAt(
  hours: BusinessHours,
  at: Date,
  holidays?: Holiday[] | null,
): { day: DayKey; date: string; hours: DayHours } | null {
  const { weekday, dateStr, minutes } = ukClock(at)
  const isHoliday = (date: string) => holidays?.some((h) => h.date === date) ?? false

  const yDay = DAYS[(DAYS.indexOf(weekday) + 6) % 7]
  const y = hours[yDay]
  const yDate = dayBefore(dateStr)
  if (y?.enabled && isOvernight(y) && minutes < toMinutes(y.close) && !isHoliday(yDate)) {
    return { day: yDay, date: yDate, hours: y }
  }

  const t = hours[weekday]
  if (t?.enabled && !isHoliday(dateStr)) {
    const open = toMinutes(t.open)
    const inShift = isOvernight(t) ? minutes >= open : minutes >= open && minutes < toMinutes(t.close)
    if (inShift) return { day: weekday, date: dateStr, hours: t }
  }
  return null
}

export function checkStoreStatus(
  isAcceptingOrders: boolean,
  businessHours: BusinessHours | null,
  holidays: Holiday[] | null,
  at: Date = new Date(),
): StoreStatusResult {
  if (!isAcceptingOrders) {
    return { isOpen: false, reason: ORDERING_PAUSED, closedUntil: null, openUntil: null }
  }

  const shift = businessHours ? openShiftAt(businessHours, at, holidays) : null
  if (shift) return { isOpen: true, reason: '', closedUntil: null, openUntil: shift.hours.close }

  const { weekday, dateStr, minutes } = ukClock(at)
  const holiday = holidays?.find(h => h.date === dateStr)
  if (holiday) {
    return { isOpen: false, reason: `Closed: ${holiday.note ?? 'holiday'}`, closedUntil: null, openUntil: null }
  }

  if (!businessHours) return { isOpen: true, reason: '', closedUntil: null, openUntil: null }

  const dayHours = businessHours[weekday]
  if (dayHours?.enabled && minutes < toMinutes(dayHours.open)) {
    return { isOpen: false, reason: 'Not open yet', closedUntil: `Opening today at ${dayHours.open}`, openUntil: null }
  }

  const next = getNextOpenDay(businessHours, weekday)
  return {
    isOpen:      false,
    reason:      dayHours?.enabled ? 'Closed for today' : 'Closed today',
    closedUntil: next ? `Opening ${next.day} at ${next.open}` : null,
    openUntil:   null,
  }
}

function getNextOpenDay(
  hours: BusinessHours,
  currentDay: DayKey,
): { day: string; open: string } | null {
  const idx = DAYS.indexOf(currentDay)
  for (let i = 1; i <= 7; i++) {
    const nextDay = DAYS[(idx + i) % 7]
    const h = hours[nextDay]
    if (h?.enabled) {
      return {
        day:  nextDay.charAt(0).toUpperCase() + nextDay.slice(1),
        open: h.open,
      }
    }
  }
  return null
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/**
 * Null when the week is valid, else a message. Closing earlier than opening is
 * allowed (it closes after midnight); only an open day with equal times is refused.
 */
export function validateBusinessHours(hours: unknown): string | null {
  if (!hours || typeof hours !== 'object' || Array.isArray(hours)) return 'Opening hours are invalid'
  for (const day of DAYS) {
    const h = (hours as Record<string, DayHours | undefined>)[day]
    if (!h?.enabled) continue
    if (!HHMM.test(h.open ?? '') || !HHMM.test(h.close ?? '')) {
      return 'Every open day needs an opening and closing time'
    }
    if (h.open === h.close) return `${capitalize(day)} opens and closes at the same time`
  }
  return null
}

/** Open days as display rows, consecutive identical days grouped: "Mon–Thu", "11:00–22:00". */
export function groupHours(hours: BusinessHours | null | undefined): { label: string; time: string }[] {
  if (!hours) return []
  const rows: { first: DayKey; last: DayKey; time: string }[] = []
  let prevOpen = false
  for (const day of DAYS) {
    const h = hours[day]
    if (!h?.enabled || !h.open || !h.close) { prevOpen = false; continue }
    const time = `${h.open}–${h.close}`
    const last = rows[rows.length - 1]
    if (prevOpen && last.time === time) last.last = day
    else rows.push({ first: day, last: day, time })
    prevOpen = true
  }
  const short = (d: DayKey) => capitalize(d.slice(0, 3))
  return rows.map((r) => ({
    label: r.first === r.last ? short(r.first) : `${short(r.first)}–${short(r.last)}`,
    time: r.time,
  }))
}
