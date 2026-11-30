// The two sounds the kitchen needs to tell apart by ear, and the rule for when the
// incoming alarm keeps ringing.
//
// Incoming (pending_approval, waiting on Accept/Reject): an urgent bell that repeats
// until the last order is dealt with, alerts are muted, or the page goes away.
// Preparing: a short, calmer rising chime, played once as an acknowledgement.
//
// Synthesised with Web Audio rather than an MP3 so each profile is a few lines of
// data, identical on every machine, and testable without a browser.

export type AlertCue = 'incoming' | 'preparing'

export interface AlertTone {
  /** Hz. */
  freq: number
  /** Seconds. */
  dur: number
  /** Seconds to wait before this tone starts, from the start of the cue. */
  at: number
  type: OscillatorType
}

export interface AlertProfile {
  tones: AlertTone[]
  /** Peak gain, 0-1. */
  gain: number
  /** ms between repeats, or null when the cue plays once. */
  repeatMs: number | null
}

export const ALARM_PROFILES: Record<AlertCue, AlertProfile> = {
  // A bright three-note bell, high and loud, repeated every 4.5s.
  incoming: {
    gain: 0.35,
    repeatMs: 4500,
    tones: [
      { freq: 988, dur: 0.16, at: 0, type: 'square' },
      { freq: 1319, dur: 0.16, at: 0.2, type: 'square' },
      { freq: 988, dur: 0.3, at: 0.4, type: 'square' },
    ],
  },
  // A single soft rising two-note ping, quieter and shorter, never looped.
  preparing: {
    gain: 0.18,
    repeatMs: null,
    tones: [
      { freq: 523, dur: 0.14, at: 0, type: 'sine' },
      { freq: 784, dur: 0.22, at: 0.15, type: 'sine' },
    ],
  },
}

/** The cue an order status should make, if any. */
export function parseAlertCue(status: string): AlertCue | null {
  if (status === 'pending_approval') return 'incoming'
  if (status === 'preparing') return 'preparing'
  return null
}

export type IncomingLoopAction = 'start' | 'keep' | 'stop' | 'none'

/**
 * What the repeating incoming alarm should do right now. Pure, so the lifecycle is
 * tested without timers: the caller keeps a boolean for "is a loop running".
 */
export function incomingLoopAction(input: {
  ordersWaiting: number
  alertsOn: boolean
  looping: boolean
}): IncomingLoopAction {
  const shouldRing = input.ordersWaiting > 0 && input.alertsOn
  if (shouldRing) return input.looping ? 'keep' : 'start'
  return input.looping ? 'stop' : 'none'
}

/** Plays a cue on a live AudioContext. Safe to call with a suspended or closed context. */
export function playCue(ctx: AudioContext, cue: AlertCue): void {
  const profile = ALARM_PROFILES[cue]
  const start = ctx.currentTime
  for (const tone of profile.tones) {
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = tone.type
    osc.frequency.value = tone.freq
    const t0 = start + tone.at
    // Short attack/decay so the tone does not click.
    gain.gain.setValueAtTime(0, t0)
    gain.gain.linearRampToValueAtTime(profile.gain, t0 + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + tone.dur)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(t0)
    osc.stop(t0 + tone.dur + 0.02)
  }
}
