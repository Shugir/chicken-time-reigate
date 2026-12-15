// "Start Shift (Keep Awake & Sound On)": one tap that unlocks Web Audio (and plays the
// chime so staff hear it works) and holds a screen wake lock for the rest of the shift.
//
// The browser drops a wake lock whenever the tab is hidden; this re-asks on every return
// to `visible`. Browsers without the Wake Lock API (older Safari, Firefox) still get the
// sound unlock and report `unsupported`, with nothing thrown and nothing logged.
//
// A factory over injected deps so the cycle is tested with fakes; `getShift()` is the
// one shared instance per tab, so switching Kitchen ↔ Dispatch keeps the shift running.

import { createWakeLockController, wakeLockSupported, type WakeLockController, type WakeLockSentinelLike } from './wake-lock'

export type ShiftWakeLock = 'off' | 'held' | 'waiting' | 'unsupported'
export interface ShiftState { on: boolean; wakeLock: ShiftWakeLock }

export interface ShiftDeps {
  nav: Navigator | undefined
  doc: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'> | undefined
  unlockAudio: () => void
  chime: () => void
}

export interface ShiftController {
  start: () => Promise<ShiftState>
  stop: () => Promise<ShiftState>
  state: () => ShiftState
  subscribe: (listener: () => void) => () => void
}

const OFF: ShiftState = { on: false, wakeLock: 'off' }

export function createShift(deps: ShiftDeps): ShiftController {
  let state: ShiftState = OFF
  let lock: WakeLockController | null = null
  const listeners = new Set<() => void>()

  const set = (next: ShiftState) => {
    state = next
    listeners.forEach((l) => l())
  }

  const reacquire = async () => {
    if (!state.on || !lock) return
    const held = await lock.acquire()
    if (state.on) set({ on: true, wakeLock: held ? 'held' : 'waiting' })
  }

  const onVisibility = () => {
    if (deps.doc?.visibilityState === 'visible') void reacquire()
  }

  async function start(): Promise<ShiftState> {
    // Both run inside the tap, which is what lets the browser start audio.
    deps.unlockAudio()
    deps.chime()
    if (state.on) return state

    if (!deps.doc || !wakeLockSupported(deps.nav)) {
      set({ on: true, wakeLock: 'unsupported' })
      return state
    }

    const nav = deps.nav as Navigator & { wakeLock: { request: (t: 'screen') => Promise<WakeLockSentinelLike> } }
    const doc = deps.doc
    lock = createWakeLockController(
      { getVisibility: () => doc.visibilityState, request: () => nav.wakeLock.request('screen') },
      () => { if (state.on) set({ on: true, wakeLock: 'waiting' }) },
    )
    doc.addEventListener('visibilitychange', onVisibility)
    set({ on: true, wakeLock: 'waiting' })
    await reacquire()
    return state
  }

  async function stop(): Promise<ShiftState> {
    deps.doc?.removeEventListener('visibilitychange', onVisibility)
    const held = lock
    lock = null
    set(OFF)
    await held?.release()
    return state
  }

  return {
    start,
    stop,
    state: () => state,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
}

let shared: ShiftController | null = null

/** The tab's shift. Browser-only; lazily wired to the shared kitchen audio. */
export function getShift(deps: () => ShiftDeps): ShiftController {
  if (!shared) shared = createShift(deps())
  return shared
}

export const SHIFT_OFF = OFF
