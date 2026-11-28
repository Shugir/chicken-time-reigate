// The restaurant runs on London time, so a timestamp is shown in London time
// whatever zone the viewer's device is in. formatTime() in lib/utils/format-date
// uses the browser zone, which reads an hour early for a customer abroad.

const ZONE = 'Europe/London'

/** HH:MM in London. */
export function londonTime(input: string | Date): string {
  const date = input instanceof Date ? input : new Date(input)
  return date.toLocaleTimeString('en-GB', { timeZone: ZONE, hour: '2-digit', minute: '2-digit' })
}

/** DD/MM/YYYY HH:MM in London. */
export function londonDateTime(input: string | Date): string {
  const date = input instanceof Date ? input : new Date(input)
  const day = date.toLocaleDateString('en-GB', { timeZone: ZONE, day: '2-digit', month: '2-digit', year: 'numeric' })
  return `${day} ${londonTime(date)}`
}
