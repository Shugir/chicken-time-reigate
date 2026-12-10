// Reporting periods in UK shop time. Dates are 'YYYY-MM-DD' London calendar days.

export type PeriodPreset = 'this_month' | 'last_month' | 'tax_year' | 'custom'
export interface DateRange { from: string; to: string }

const YMD = /^\d{4}-\d{2}-\d{2}$/
export const isYmd = (s: unknown): s is string =>
  typeof s === 'string' && YMD.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`))
    && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s)

/** Today's London calendar date. */
export function londonToday(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

const pad = (n: number) => String(n).padStart(2, '0')
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate() // m is 1-based

/** This month, last month, or the UK tax year (6 April to 5 April) containing `now`. */
export function presetRange(preset: Exclude<PeriodPreset, 'custom'>, now: Date): DateRange {
  const [y, m, d] = londonToday(now).split('-').map(Number)
  if (preset === 'this_month') return { from: `${y}-${pad(m)}-01`, to: `${y}-${pad(m)}-${pad(lastDay(y, m))}` }
  if (preset === 'last_month') {
    const ly = m === 1 ? y - 1 : y
    const lm = m === 1 ? 12 : m - 1
    return { from: `${ly}-${pad(lm)}-01`, to: `${ly}-${pad(lm)}-${pad(lastDay(ly, lm))}` }
  }
  const start = m > 4 || (m === 4 && d >= 6) ? y : y - 1
  return { from: `${start}-04-06`, to: `${start + 1}-04-05` }
}

/** The UTC instant London's day `ymd` begins (handles GMT/BST). */
export function londonDayStartIso(ymd: string): string {
  const utcMidnight = new Date(`${ymd}T00:00:00Z`)
  const londonHour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', hourCycle: 'h23' }).format(utcMidnight))
  return new Date(utcMidnight.getTime() - londonHour * 3_600_000).toISOString()
}

/** The day after `ymd`, for half-open [from, to + 1) timestamp ranges. */
export function nextYmd(ymd: string): string {
  const d = new Date(`${ymd}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}

// ---- Report buckets -------------------------------------------------------------

export type Bucket = 'day' | 'week' | 'month' | 'year'
export const BUCKETS: readonly Bucket[] = ['day', 'week', 'month', 'year']

const ymdFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' })
/** The London calendar day an instant falls on (a 00:30 BST order belongs to that day, not the UTC one). */
export const londonYmd = (iso: string | Date) => ymdFormat.format(typeof iso === 'string' ? new Date(iso) : iso)

const timeFormat = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
export const londonTime = (iso: string) => timeFormat.format(new Date(iso))
const stampFormat = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
export const londonStamp = (iso: string | Date) => stampFormat.format(typeof iso === 'string' ? new Date(iso) : iso)

/** Monday of the UK week (Mon–Sun) containing `ymd`. */
export function mondayOf(ymd: string): string {
  const d = new Date(`${ymd}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7))
  return d.toISOString().slice(0, 10)
}

/** The bucket key for a London calendar day. */
export function bucketOf(ymd: string, bucket: Bucket): string {
  if (bucket === 'day') return ymd
  if (bucket === 'week') return mondayOf(ymd)
  if (bucket === 'month') return ymd.slice(0, 7)
  return ymd.slice(0, 4)
}

/** Every bucket key from `from` to `to`, in order, so empty periods still show as rows. */
export function bucketKeys(range: DateRange, bucket: Bucket): string[] {
  const keys: string[] = []
  for (let d = range.from; d <= range.to; d = nextYmd(d)) {
    const k = bucketOf(d, bucket)
    if (keys[keys.length - 1] !== k) keys.push(k)
  }
  return keys
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const dayLabel = (ymd: string) => `${Number(ymd.slice(8, 10))} ${MONTHS[Number(ymd.slice(5, 7)) - 1]} ${ymd.slice(0, 4)}`
export const ukDate = dayLabel

export function bucketLabel(key: string, bucket: Bucket): string {
  if (bucket === 'day') return dayLabel(key)
  if (bucket === 'week') return `w/c ${dayLabel(key)}`
  if (bucket === 'month') return `${MONTHS[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}`
  return key
}

/** UK tax year starting 6 April of `startYear`, e.g. 2026 → 2026/27. */
export const taxYearRange = (startYear: number): DateRange => ({ from: `${startYear}-04-06`, to: `${startYear + 1}-04-05` })
export const taxYearLabel = (startYear: number) => `${startYear}/${String((startYear + 1) % 100).padStart(2, '0')}`
export const taxYearOf = (now: Date) => Number(presetRange('tax_year', now).from.slice(0, 4))

/** Longest range a report accepts, a guard against accidental decade-long queries. */
export const MAX_RANGE_DAYS = 3 * 366
export function rangeDays(r: DateRange): number {
  return Math.round((Date.parse(`${r.to}T00:00:00Z`) - Date.parse(`${r.from}T00:00:00Z`)) / 86_400_000) + 1
}

// ---- Hub period control -----------------------------------------------------------

export type HubPreset = 'day' | 'daily' | 'weekly' | 'monthly' | 'annual' | 'tax_year' | 'custom'
export interface HubPeriod { preset: HubPreset; day: string; from: string; to: string; year: number; taxYear: number }

export const defaultHubPeriod = (now: Date): HubPeriod => ({
  preset: 'daily', day: londonToday(now), ...presetRange('this_month', now), year: Number(londonToday(now).slice(0, 4)), taxYear: taxYearOf(now),
})

/** The range and breakdown a period control asks for. */
export function resolveHubPeriod(p: HubPeriod): DateRange & { bucket: Bucket } {
  switch (p.preset) {
    case 'day': return { from: p.day, to: p.day, bucket: 'day' }
    case 'daily': return { from: p.from, to: p.to, bucket: 'day' }
    case 'weekly': return { from: p.from, to: p.to, bucket: 'week' }
    case 'monthly': return { from: p.from, to: p.to, bucket: 'month' }
    case 'annual': return { from: `${p.year}-01-01`, to: `${p.year}-12-31`, bucket: 'month' }
    case 'tax_year': return { ...taxYearRange(p.taxYear), bucket: 'month' }
    case 'custom': return { from: p.from, to: p.to, bucket: isYmd(p.from) && isYmd(p.to) && rangeDays(p) > 62 ? 'month' : 'day' }
  }
}

export const HUB_PRESETS: readonly HubPreset[] = ['day', 'daily', 'weekly', 'monthly', 'annual', 'tax_year', 'custom']
