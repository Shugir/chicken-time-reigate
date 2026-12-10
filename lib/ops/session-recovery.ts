// Keeps a long shift alive: a token that expires mid-shift must never leave a kitchen
// tablet or a driver's phone looking frozen on old orders, and a poll that fires while
// the previous one is still running must not pile up.
//
// Both pieces are plain functions over plain state so they can be tested without a
// browser, a network or a real Supabase session.

/** `supabase.auth.refreshSession` and friends return this shape. */
export type RefreshResult = { success?: boolean; data?: { session?: unknown } | null } | undefined | null
export type Refresher = () => Promise<RefreshResult>

export function isAuthFailure(status: number): boolean {
  return status === 401
}

/** True when the refresh call threw, or came back without a usable session. */
export async function refreshSessionFailure(refresh: Refresher): Promise<boolean> {
  try {
    const result = await refresh()
    if (!result) return true
    if (result.success === false) return true
    return !result.data?.session
  } catch {
    return true
  }
}

export interface RecoveryOutcome {
  response: Response
  sessionExpired: boolean
}

/**
 * Runs `fetchFn`, and on a 401 refreshes the session exactly once and retries exactly
 * once. Anything else — including a second 401 — is handed back to the caller, with
 * `sessionExpired` set when the token could not be made good. No retry loop, by design:
 * a revoked session must surface as a banner, not as a hammering client.
 */
export async function runWithSessionRecovery(
  fetchFn: () => Promise<Response>,
  refresh: Refresher,
): Promise<RecoveryOutcome> {
  let response = await fetchFn()
  if (!isAuthFailure(response.status)) return { response, sessionExpired: false }

  if (await refreshSessionFailure(refresh)) return { response, sessionExpired: true }

  response = await fetchFn()
  return { response, sessionExpired: isAuthFailure(response.status) }
}

/**
 * Mutable one-slot tracker behind the safety-net poll. `inFlight` is the single source
 * of truth for "a request is already running", so the interval, the Realtime callback
 * and a manual tap can all ask for a sync without ever stacking requests.
 */
export interface SyncSlot {
  inFlight: boolean
  /** How many callers were folded into an in-flight request. */
  joined: number
  /** How many callers were dropped because one was already running. */
  skipped: number
}

export function createSyncSlot(): SyncSlot {
  return { inFlight: false, joined: 0, skipped: 0 }
}

export type SyncedOutcome = 'ran' | 'skipped'

/**
 * Runs `task` unless another call is already running.
 *
 * - Default (`join: false`): a poll tick or a Realtime callback. If something is
 *   already in flight it is skipped — the running request will pick up the same data.
 * - `join: true`: a user-visible resync (`syncNow`, coming back from Maps, back online).
 *   It is also skipped rather than duplicated, but counted as joined, because the
 *   in-flight request satisfies it.
 */
/**
 * The longest one sync may hold the slot. A request that never settles (a phone locked
 * mid-fetch, a Wi-Fi → 4G handover) used to keep `inFlight` set forever, so every later
 * poll, realtime event and wake-up was skipped and the board froze until a reload.
 */
export const SYNC_TIMEOUT_MS = 15_000

export class SyncTimeoutError extends Error {
  constructor() { super('sync timed out') }
}

export async function runSynced(
  slot: SyncSlot,
  task: () => Promise<void>,
  opts: { join?: boolean; timeoutMs?: number } = {},
): Promise<SyncedOutcome> {
  if (slot.inFlight) {
    if (opts.join) slot.joined++
    else slot.skipped++
    return 'skipped'
  }
  slot.inFlight = true
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([
      task(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new SyncTimeoutError()), opts.timeoutMs ?? SYNC_TIMEOUT_MS)
      }),
    ])
    return 'ran'
  } finally {
    clearTimeout(timer)
    slot.inFlight = false
  }
}
