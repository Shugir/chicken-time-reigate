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
/** True only while a click/key handler we own is running: the fallback where navigator.userActivation is missing. */
let inGestureHandler = false
/** WeakSet so a lost reference to the window does not keep it alive. */
let listeningOn: Window | null = null

function ctor(): AudioCtor | null {
  if (typeof window === 'undefined') return null
  const w = window as unknown as { AudioContext?: AudioCtor; webkitAudioContext?: AudioCtor }
  return w.AudioContext ?? w.webkitAudioContext ?? null
}

/**
 * The shared context, or null when none exists yet. Never creates one: browsers log an
 * autoplay warning for every AudioContext created (or resumed) before a user gesture, so
 * creation happens only in unlockAudio once the page has been activated.
 */
export function getAudioContext(): AudioContext | null {
  return context
}

/** True when this browser has Web Audio at all. */
export function audioSupported(): boolean {
  return ctor() !== null
}

/**
 * Is a user gesture happening right now? Chrome logs "The AudioContext was not allowed
 * to start" for any create or resume outside one, even after an earlier gesture (a
 * modifier key, a focus or visibility return, a poll). So: transient activation only,
 * navigator.userActivation.isActive where the browser has it, otherwise only inside a
 * handler that told us it is one.
 */
function gestureActive(): boolean {
  const ua = typeof navigator === 'undefined'
    ? undefined
    : (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation
  if (ua) return ua.isActive === true
  return inGestureHandler
}

function createContext(): AudioContext | null {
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
 * Creates (once) and resumes the shared context, but only during a user gesture. Safe to
 * call from mount effects, polls, focus and Realtime callbacks: outside a gesture it only
 * notes a context that is already running, and never creates or resumes one.
 */
export function unlockAudio(): void {
  if (context?.state === 'running') {
    unlocked = true
    return
  }
  if (!gestureActive()) return
  const ctx = createContext()
  if (!ctx) return
  if (ctx.state === 'running') {
    unlocked = true
    return
  }
  Promise.resolve(ctx.resume?.())
    .then(() => { unlocked = ctx.state === 'running' })
    .catch(() => { unlocked = false })
}

/** For click handlers (Start Shift, Sound On): this call is itself the gesture. */
export function unlockAudioFromGesture(): void {
  inGestureHandler = true
  try {
    unlockAudio()
  } finally {
    inGestureHandler = false
  }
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

  // Only events that count as user activation: touchstart and pointerdown do not, and
  // creating audio in them is exactly what logs the autoplay warning on phones.
  // unlockAudio still checks navigator.userActivation.isActive, so a key that does not
  // count as activation (a bare modifier, say) creates nothing.
  const onGesture = () => { if (context?.state !== 'running') unlockAudioFromGesture() }
  // Re-resume when the tab is shown again: browsers suspend background tabs. Only an
  // existing context, and unlockAudio itself waits for activation.
  const onVisible = () => {
    if (win.document?.visibilityState === 'visible' && context) unlockAudio()
  }

  win.addEventListener('pointerup', onGesture, opts)
  win.addEventListener('keydown', onGesture, opts)
  win.addEventListener('click', onGesture, opts)
  win.document?.addEventListener('visibilitychange', onVisible)

  return () => {
    win.removeEventListener('pointerup', onGesture, opts)
    win.removeEventListener('keydown', onGesture, opts)
    win.removeEventListener('click', onGesture, opts)
    win.document?.removeEventListener('visibilitychange', onVisible)
    if (listeningOn === win) listeningOn = null
  }
}

/**
 * The context to play through, or null to skip the sound quietly: no gesture yet means
 * no context, and nothing is created or resumed here. A context the browser suspended
 * after activation is nudged back.
 */
function playableContext(): AudioContext | null {
  const ctx = context
  if (!ctx) return null
  if (ctx.state === 'suspended' && gestureActive()) {
    Promise.resolve(ctx.resume?.()).catch(() => {})
  }
  return ctx
}

/** Plays a cue through the shared context. False when audio cannot play right now. */
export function fireCue(cue: AlertCue): boolean {
  const ctx = playableContext()
  if (!ctx) return false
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
  const ctx = playableContext()
  if (!ctx) return false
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
  if (!audioSupported()) return false
  return !unlocked
}

/** Test seam: forget the context and unlock state. */
export function resetAudioForTests(): void {
  context = null
  unlocked = false
  inGestureHandler = false
  listeningOn = null
}
