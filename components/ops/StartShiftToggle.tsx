'use client'

import { useCallback, useSyncExternalStore } from 'react'
import { Power } from 'lucide-react'
import { fireCue, unlockAudioFromGesture } from '@/lib/kitchen/audio'
import { getShift, SHIFT_OFF, type ShiftState } from '@/lib/ops/shift'

const shift = () => getShift(() => ({
  nav: typeof navigator === 'undefined' ? undefined : navigator,
  doc: typeof document === 'undefined' ? undefined : document,
  unlockAudio: unlockAudioFromGesture,
  chime: () => { fireCue('preparing') },
}))

const STATUS: Record<ShiftState['wakeLock'], string> = {
  off: '',
  held: 'Screen kept awake · sound on',
  waiting: 'Sound on · keeping screen awake…',
  unsupported: 'Sound on · keep this screen awake in device settings',
}

/** "Start Shift (Keep Awake & Sound On)" for the kitchen, dispatch and /ops screens. */
export function StartShiftToggle() {
  const state = useSyncExternalStore(
    (l) => shift().subscribe(l),
    () => shift().state(),
    () => SHIFT_OFF,
  )
  const toggle = useCallback(() => { void (state.on ? shift().stop() : shift().start()) }, [state.on])

  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={state.on}
      aria-label={state.on ? 'On shift: tap to end' : 'Start Shift (Keep Awake & Sound On)'}
      title={state.on ? STATUS[state.wakeLock] : 'Keeps the screen awake and turns order sounds on'}
      className={`h-11 shrink-0 inline-flex items-center gap-2 rounded-lg px-3 text-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
        state.on ? 'bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30' : 'bg-brand-red text-white hover:bg-brand-red/90'
      }`}
    >
      <Power size={14} aria-hidden="true" />
      {state.on
        ? <span>On Shift</span>
        : <><span className="2xl:hidden">Start Shift</span><span className="hidden 2xl:inline">Start Shift (Keep Awake &amp; Sound On)</span></>}
      <span className="sr-only" aria-live="polite">{state.on ? STATUS[state.wakeLock] : ''}</span>
    </button>
  )
}
