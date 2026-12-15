/** Within this many characters of the limit, screen readers hear the count. */
const COUNTER_ANNOUNCE_FROM = 20

/**
 * Live character count, turning red past the API limit. Only the last stretch
 * before the limit is announced, so screen readers are not told every keystroke.
 */
export function Counter({ value, max }: { value: string; max: number }) {
  const remaining = max - value.length
  const over = remaining < 0
  const announcement = remaining > COUNTER_ANNOUNCE_FROM ? ''
    : over ? `${-remaining} characters over the limit` : `${remaining} characters left`
  return (
    <span className={`text-xs tabular-nums ${over ? 'text-red-400 font-semibold' : 'text-zinc-500'}`}>
      <span aria-hidden="true">{value.length}/{max}</span>
      <span className="sr-only" aria-live="polite">{announcement}</span>
    </span>
  )
}
