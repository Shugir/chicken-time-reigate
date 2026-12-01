// One AudioContext for the whole tab, shared by the kitchen display and the dispatch
// board.
//
// It has to outlive a page: the operator watches /kitchen, clicks through to
// /admin/dispatch and comes back. A context created per mount is born `suspended`, so
// the repeating incoming alarm rang into nothing until they toggled Alerts Off then On.
// A module-level singleton survives those client-side navigations, and a global
// gesture listener keeps it `running`, so returning to the board rings immediately.
//
// Everything here is browser-only and fails silent: with no Web Audio the screens still
// work, they just make no sound.

import type { AlertCue, AlertTone } from './alerts'
import { playCue } from './alerts'

type AudioCtor = new () => AudioContext

let context: AudioContext | null = null
let unlocked = false
/** WeakSet so a lost reference to the window does not keep it alive. */
let listeningOn: Window | null = null

function ctor(): AudioCtor | null {
  if (typeof window === 'undefined') return null
  const w = window as unknown as { AudioContext?: AudioCtor; webkitAudioContext?: AudioCtor }
  return w.AudioContext ?? w.webkitAudioContext ?? null
}

/** The shared context, created on first use. Null when Web Audio is unavailable. */
export function getAudioContext(): AudioContext | null {
  if (context) return context
  const Ctor = ctor()
  if (!Ctor) return null
  try {
    context = new Ctor()
    return context
  } catch {
    return null
  }
}

/** True once a gesture in this tab has let the browser start audio. */
export function isAudioUnlocked(): boolean {
  return unlocked
}

/**
 * Called from a user gesture (and on mount/return). Resumes the shared context rather
 * than creating another, so navigating never strands the alarm on a dead one.
 */
export function unlockAudio(): void {
  const ctx = getAudioContext()
  if (!ctx) return
  if (ctx.state === 'running') {
    unlocked = true
    return
  }
  Promise.resolve(ctx.resume?.())
    .then(() => { unlocked = ctx.state === 'running' })
    .catch(() => { unlocked = false })
}

/**
 * Attaches the global gesture unlock once per window: any pointer, key or touch keeps
 * the context running, including the click that navigates to the dispatch board.
 * Returns a cleanup function.
 */
export function attachGestureUnlock(win: Window = window): () => void {
  if (listeningOn === win) return () => {}
  listeningOn = win
  const opts = { capture: true, passive: true } as const

  const onGesture = () => unlockAudio()
  // Re-resume when the tab is shown again: browsers suspend background tabs.
  const onVisible = () => {
    if (win.document?.visibilityState === 'visible') unlockAudio()
  }

  win.addEventListener('pointerdown', onGesture, opts)
  win.addEventListener('keydown', onGesture, opts)
  win.addEventListener('touchstart', onGesture, opts)
  win.addEventListener('click', onGesture, opts)
  win.document?.addEventListener('visibilitychange', onVisible)

  return () => {
    win.removeEventListener('pointerdown', onGesture, opts)
    win.removeEventListener('keydown', onGesture, opts)
    win.removeEventListener('touchstart', onGesture, opts)
    win.removeEventListener('click', onGesture, opts)
    win.document?.removeEventListener('visibilitychange', onVisible)
    if (listeningOn === win) listeningOn = null
  }
}

/** Plays a cue through the shared context. False when audio cannot play right now. */
export function fireCue(cue: AlertCue): boolean {
  const ctx = getAudioContext()
  if (!ctx) return false
  // A context the browser suspended must be nudged, but a cue still needs a gesture to
  // be heard; unlocking is the caller's job, this just tries.
  if (ctx.state === 'suspended') {
    Promise.resolve(ctx.resume?.()).catch(() => {})
  }
  try {
    playCue(ctx, cue)
    return true
  } catch {
    return false
  }
}

/**
 * Plays an arbitrary tone list through the same shared context — the driver's new-job
 * chime, say. Exists so a second screen can have its own sound without opening a second
 * AudioContext, which is exactly how the kitchen alarm once rang into nothing.
 */
export function fireTones(tones: AlertTone[], gain: number): boolean {
  const ctx = getAudioContext()
  if (!ctx) return false
  if (ctx.state === 'suspended') {
    Promise.resolve(ctx.resume?.()).catch(() => {})
  }
  try {
    const start = ctx.currentTime
    for (const tone of tones) {
      const osc = ctx.createOscillator()
      const envelope = ctx.createGain()
      osc.type = tone.type
      osc.frequency.value = tone.freq
      const t0 = start + tone.at
      envelope.gain.setValueAtTime(0, t0)
      envelope.gain.linearRampToValueAtTime(gain, t0 + 0.02)
      envelope.gain.exponentialRampToValueAtTime(0.0001, t0 + tone.dur)
      osc.connect(envelope)
      envelope.connect(ctx.destination)
      osc.start(t0)
      osc.stop(t0 + tone.dur + 0.02)
    }
    return true
  } catch {
    return false
  }
}

/**
 * Whether the repeating alarm should be sounding at all: a waiting order and alerts on.
 * Kept separate from the loop state so an already-running loop still re-checks audio.
 */
export function alarmShouldSound(input: { ordersWaiting: number; alertsOn: boolean }): boolean {
  return input.ordersWaiting > 0 && input.alertsOn
}

/**
 * Whether to show "audio paused by the browser — click anywhere". Only a genuinely cold
 * load: alerts wanted and no gesture has unlocked this tab yet. Playwright's synthetic
 * clicks do not satisfy Chrome's autoplay policy, so a suspended context still counts as
 * locked even after a click — the banner clears on the unlock itself, not on the click.
 */
export function audioBannerVisible(alertsOn: boolean): boolean {
  if (!alertsOn) return false
  if (!getAudioContext()) return false
  return !unlocked
}

/** Test seam: forget the context and unlock state. */
export function resetAudioForTests(): void {
  context = null
  unlocked = false
  listeningOn = null
}
