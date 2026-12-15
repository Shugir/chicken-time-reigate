'use client'

// Rings the driver's phone once when a genuinely new delivery lands on the board.
//
// The rules live in ./alerts (pure, tested): the first observation never rings, an
// unchanged 12s poll never rings, and a muted board never rings. This hook only owns the
// side effects — one shared AudioContext unlocked by the first gesture, the chime, and the
// vibration — so the page stays about layout.

import { useCallback, useEffect, useRef } from 'react'
import { attachGestureUnlock, fireTones, unlockAudio, unlockAudioFromGesture } from '@/lib/kitchen/audio'
import { detectNewAssignments, DRIVER_CHIME_GAIN, DRIVER_NEW_ASSIGNMENT_TONES, vibrate } from './alerts'

export function useNewAssignmentAlert(input: {
  /** Order ids currently on the board. */
  orderIds: readonly string[]
  /** The driver's Sound On/Off toggle. */
  alertsOn: boolean
  /** Awaiting the first successful load: nothing to compare against yet. */
  ready: boolean
  /** Told about genuinely new ids (muted or not), for the on-screen banner. */
  onNew?: (ids: string[]) => void
}): { notifyNow: () => void } {
  const seenRef = useRef<readonly string[] | null>(null)
  const alertsOnRef = useRef(input.alertsOn)
  const onNewRef = useRef(input.onNew)
  useEffect(() => { alertsOnRef.current = input.alertsOn }, [input.alertsOn])
  useEffect(() => { onNewRef.current = input.onNew })

  // A module-level context survives client-side navigation, so a driver who taps into
  // Maps and comes back still has audio; the global gesture unlock is what keeps it
  // `running` on a phone that suspended it.
  useEffect(() => {
    unlockAudio()
    return attachGestureUnlock(window)
  }, [])

  useEffect(() => {
    // Before the first load there is no "previous" list, and remembering an empty one
    // would ring for every order already assigned at sign-in.
    if (!input.ready) return

    const { added, shouldAlert } = detectNewAssignments({
      current: input.orderIds,
      previous: seenRef.current,
      alertsOn: alertsOnRef.current,
    })

    // Remember the ids regardless, so the next poll compares against this paint.
    seenRef.current = input.orderIds

    // The banner shows even when muted (seenRef is non-null here, so never on first paint).
    if (added.length > 0) onNewRef.current?.(added)
    if (shouldAlert) {
      fireTones(DRIVER_NEW_ASSIGNMENT_TONES, DRIVER_CHIME_GAIN)
      vibrate(undefined, typeof navigator === 'undefined' ? null : navigator)
    }
  }, [input.orderIds, input.ready])

  // Let the Alerts toggle itself unlock audio: the tap that turns alerts on is the
  // gesture browsers require before any sound can play.
  const notifyNow = useCallback(() => { unlockAudioFromGesture() }, [])

  return { notifyNow }
}
