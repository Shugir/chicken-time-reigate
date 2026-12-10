/** UK midnight today, as an instant, so "Today" means the shop's day in GMT and BST. */
export function londonMidnight(now: Date): Date {
  const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(now)
  const utcMidnight = new Date(`${ymd}T00:00:00Z`)
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', hourCycle: 'h23' }).format(utcMidnight))
  return new Date(utcMidnight.getTime() - hour * 3_600_000)
}
