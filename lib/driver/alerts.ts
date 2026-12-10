// When a driver's phone should make a noise, and what it should sound like.
//
// A driver's board polls every 12s and re-renders on every realtime event. The phone must
// ring for a *new job*, not on the first paint and not on every poll that comes back with
// the same two stops. So the rule is about ids, not about counts: a chime is earned only
// by an order id that was not in the list the last time the driver was told the news.
//
// Pure and timer-free, so every branch is unit-tested without audio, a phone or a clock.

import type { AlertTone } from '@/lib/kitchen/alerts'

/** Two crisp notes, rising — distinct from the kitchen's bell and its delivering chime. */
export const DRIVER_NEW_ASSIGNMENT_TONES: AlertTone[] = [
  { freq: 880, dur: 0.16, at: 0, type: 'triangle' },
  { freq: 1318.51, dur: 0.24, at: 0.17, type: 'triangle' },
]

/** Peak gain for the chime. Louder than the kitchen ack, quieter than its alarm. */
export const DRIVER_CHIME_GAIN = 0.25

/** 200ms on, 100ms off, 200ms on: felt in a pocket through a jacket. */
export const DRIVER_VIBRATION_PATTERN = [200, 100, 200]

/** Realtime topic the driver board subscribes to; the server pings it on (un)assignment. */
export const driverTopic = (driverId: string) => `driver-orders-${driverId}`
export const ASSIGNMENT_EVENT = 'assignment-changed'

/** Banner text for newly assigned orders: short refs, so it fits a 375px screen. */
export function newAssignmentBanner(ids: readonly string[]): string {
  if (ids.length === 0) return ''
  const refs = ids.slice(0, 3).map((id) => `#${id.slice(-6).toUpperCase()}`).join(', ')
  const more = ids.length > 3 ? ` +${ids.length - 3}` : ''
  return `${ids.length === 1 ? 'New delivery assigned' : 'New deliveries assigned'} — ${refs}${more}`
}

export interface NewAssignmentInput {
  /** Order ids on the board now. */
  current: readonly string[]
  /** The ids the board held at the previous observation, or null before the first load. */
  previous: readonly string[] | null
  /** The driver's Alerts toggle. */
  alertsOn: boolean
}

export interface NewAssignmentResult {
  /** Ids present now that were not present before. Empty when nothing is new. */
  added: string[]
  /** True only when there is at least one new id and alerts are on. */
  shouldAlert: boolean
}

/**
 * The first observation (previous === null) never alerts: arriving on the board, or coming
 * back from the Maps tab, must not blast a chime for stops already on the phone. Silence
 * is also correct when the list shrinks, when it is unchanged, or when alerts are off.
 */
export function detectNewAssignments(input: NewAssignmentInput): NewAssignmentResult {
  if (input.previous === null) return { added: [], shouldAlert: false }

  const known = new Set(input.previous)
  const added = input.current.filter((id) => !known.has(id))
  return { added, shouldAlert: added.length > 0 && input.alertsOn }
}

/** `navigator.vibrate` is missing on iOS Safari; a silent skip is correct there. */
export function vibrate(
  pattern: readonly number[] = DRIVER_VIBRATION_PATTERN,
  nav?: { vibrate?: unknown } | null,
): boolean {
  try {
    const fn = nav?.vibrate
    if (typeof fn !== 'function') return false
    return (fn as (p: number[]) => boolean).call(nav, Array.from(pattern)) === true
  } catch {
    return false
  }
}

/**
 * What to tell the driver. A count, not a list: the cards underneath already show every
 * new stop, and a long customer name must never widen a 375px header.
 */
export function newAssignmentMessage(count: number): string {
  if (count <= 0) return ''
  return count === 1 ? 'New delivery assigned' : `${count} new deliveries assigned`
}
