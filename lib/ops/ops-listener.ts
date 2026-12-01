// Whether a network/visibility event deserves a resync.
//
// Browsers are inconsistent here: some fire `online` two or three times for one
// reconnect, and some fire `visibilitychange` several times in a second while the
// address bar animates. Each of those must not turn into a burst of requests against
// the same endpoint, so only a real change of state counts. `offline` is the exception:
// it is cheap, it only flips the banner, and it must never be swallowed.

export type ReactorEvent = 'online' | 'offline' | 'visible'

export function shouldReactTo(
  event: ReactorEvent,
  previous: ReactorEvent | null,
): boolean {
  switch (event) {
    case 'offline':
      return true
    case 'online':
      return previous !== 'online'
    case 'visible':
      return previous !== 'visible'
    default:
      return false
  }
}
