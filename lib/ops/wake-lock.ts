// Screen Wake Lock, isolated behind a factory so the acquire/release cycle can be tested
// against a fake document instead of a real tablet.
//
// The browser drops a wake lock whenever the page is backgrounded — a driver switching
// to Google Maps, a tablet briefly sleeping, an app switch on iOS. Re-acquiring only
// happens if we ask again on the way back, so the `release` event is wired to do that.
// Nothing here throws: no support, a refused request and a closed document all resolve
// to "no wake lock", and every screen still works.

export interface WakeLockSentinelLike {
  released: boolean
  release: () => Promise<void>
  addEventListener?: (type: 'release', listener: () => void) => void
}

export interface WakeLockDeps {
  getVisibility: () => DocumentVisibilityState
  request: () => Promise<WakeLockSentinelLike>
}

export interface WakeLockController {
  /** Asks for the lock if it is worth asking, and returns true when one is held. */
  acquire: () => Promise<boolean>
  /** Drops the lock, if any, and stops listening for its release. */
  release: () => Promise<void>
  isHeld: () => boolean
  /** Pointer used by tests and by the release listener. */
  current: () => WakeLockSentinelLike | null
}

/**
 * `navigator.wakeLock` is not in the DOM typings for every target, and Safari has no
 * implementation at all, so it is probed rather than assumed.
 */
export function wakeLockSupported(nav: Navigator | undefined): boolean {
  const w = nav as unknown as { wakeLock?: { request?: unknown } } | undefined
  return typeof w?.wakeLock?.request === 'function'
}

export function createWakeLockController(
  deps: WakeLockDeps,
  onReleased?: () => void,
): WakeLockController {
  let sentinel: WakeLockSentinelLike | null = null
  let requestInFlight = false
  let disposed = false

  const isHeld = () => sentinel !== null && !sentinel.released

  async function acquire(): Promise<boolean> {
    if (disposed) return false
    if (deps.getVisibility() !== 'visible') return isHeld()
    if (isHeld()) return true
    // A second request while the first is pending would hand back a second sentinel and
    // leak one of them; the browser also refuses a doubled request on some platforms.
    if (requestInFlight) return false
    requestInFlight = true
    try {
      const next = await deps.request()
      if (disposed) {
        // Unmounted while the request was in flight: hand it straight back.
        await next.release().catch(() => {})
        return false
      }
      sentinel = next
      next.addEventListener?.('release', () => {
        if (sentinel === next) sentinel = null
        if (disposed) return
        // A system-triggered release (page hidden) is re-acquired on the way back.
        onReleased?.()
      })
      return true
    } catch {
      // Denied, unsupported, or the document lost focus mid-request: not an error.
      return false
    } finally {
      requestInFlight = false
    }
  }

  async function release(): Promise<void> {
    disposed = true
    const held = sentinel
    sentinel = null
    if (!held) return
    await held.release().catch(() => {})
  }

  return { acquire, release, isHeld, current: () => sentinel }
}
