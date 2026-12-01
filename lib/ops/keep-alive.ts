// Connection state for the three live operational screens (/kitchen, /admin/dispatch,
// /driver). Everything here is a pure function of its arguments: the hook owns the
// timers and the browser APIs, these functions own the rules, so every branch is
// testable without a socket, a clock or a logout.

/** The three states the status pill can show. */
export type ConnectionStatus = 'live' | 'reconnecting' | 'offline'

export const CONNECTION_STATUS_LABELS: Record<ConnectionStatus, string> = {
  live: 'Live',
  reconnecting: 'Reconnecting',
  offline: 'Offline',
}

/**
 * Realtime channel states that mean "the socket is broken, start over".
 * `CONNECTING` is deliberately absent: it is the normal opening state and the
 * socket may still come up on its own.
 */
export const CHANNEL_STATUS_NEEDS_RESUBSCRIBE = ['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'] as const

export type ChannelStatus =
  | 'SUBSCRIBED'
  | 'CONNECTING'
  | 'TIMED_OUT'
  | 'CLOSED'
  | 'CHANNEL_ERROR'

export function isChannelHealthy(channel: ChannelStatus): boolean {
  return channel === 'SUBSCRIBED'
}

/** 2s → 4s → 8s → 15s, then flat 30s. Reset by the caller on a successful subscribe. */
const BACKOFF_STEPS_MS = [2_000, 4_000, 8_000, 15_000]
export const MAX_BACKOFF_MS = 30_000

/**
 * Delay before the attempt that follows `attempt` failures. Attempt 0 is the first
 * retry, so it waits 2s. A negative or fractional attempt is treated as the first.
 */
export function nextBackoff(attempt: number): number {
  const index = Math.max(0, Math.floor(attempt) || 0)
  if (index >= BACKOFF_STEPS_MS.length) return MAX_BACKOFF_MS
  return BACKOFF_STEPS_MS[index]
}

export interface ConnectionInput {
  online: boolean
  channel: ChannelStatus
  /** When the last successful data sync landed, or null if nothing has synced yet. */
  lastSyncedAt: number | null
  /** Set when the most recent sync attempt ended in a network failure or non-401 error. */
  lastSyncFailed: boolean
  now: number
}

/**
 * The pill's state.
 *
 * Freshness is intentionally *not* derived from the age of `lastSyncedAt`: a healthy
 * socket that simply has nothing new to say is still live, and a slow poll must not
 * flicker the pill amber. Only an explicit failure or a broken channel moves it to
 * reconnecting. `now` is accepted for call-site symmetry and future staleness rules.
 */
export function resolveConnectionStatus(input: ConnectionInput): ConnectionStatus {
  if (!input.online) return 'offline'
  if (input.lastSyncFailed) return 'reconnecting'
  if (input.lastSyncedAt === null) return 'reconnecting'
  if (!isChannelHealthy(input.channel)) return 'reconnecting'
  return 'live'
}

/**
 * Only a 401 means the token is no longer good. A 403 is an authorisation answer
 * ("not a driver"), and retrying it with a fresh token would be pointless.
 */
export function needsSessionRefresh(status: number): boolean {
  return status === 401
}

export const EARLY_REFRESH_AFTER_MS = 5 * 60_000

/**
 * A phone that was asleep for a while, or a tablet left on a different tab, comes back
 * with a token close to expiry. Refresh it before the first fetch rather than burning
 * a guaranteed 401 round trip.
 */
export function shouldEarlyRefresh(input: { online: boolean; hiddenForMs: number | null }): boolean {
  if (!input.online) return false
  if (input.hiddenForMs === null) return false
  return input.hiddenForMs > EARLY_REFRESH_AFTER_MS
}
