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
