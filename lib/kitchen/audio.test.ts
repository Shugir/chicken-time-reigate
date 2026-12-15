import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { ALARM_PROFILES, incomingLoopAction, parseAlertCue } from './alerts'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  getAudioContext,
  isAudioUnlocked,
  unlockAudio,
  unlockAudioFromGesture,
  attachGestureUnlock,
  fireCue,
  fireTones,
  resetAudioForTests,
  alarmShouldSound,
  audioBannerVisible,
} from './audio'

// A minimal AudioContext stand-in: enough for the module to create, resume and check
// state without a browser.
class FakeContext {
  state: 'suspended' | 'running' | 'closed' = 'suspended'
  currentTime = 0
  destination = {}
  resume = vi.fn(async () => { this.state = 'running' })
  createOscillator = vi.fn(() => ({
    type: 'sine', frequency: { value: 0 },
    connect: vi.fn(), start: vi.fn(), stop: vi.fn(),
  }))
  createGain = vi.fn(() => ({
    gain: { setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
    connect: vi.fn(),
  }))
}

let created: FakeContext[] = []

beforeEach(() => {
  created = []
  resetAudioForTests()
  vi.stubGlobal('window', {
    AudioContext: class { constructor() { const c = new FakeContext(); created.push(c); return c } },
  })
})

afterEach(() => { vi.unstubAllGlobals(); resetAudioForTests() })

describe('alarmShouldSound', () => {
  const waiting = (n: number) => ({ ordersWaiting: n, alertsOn: true, looping: false })

  it('rings whenever the queue has a waiting order and alerts are on', () => {
    expect(alarmShouldSound(waiting(1))).toBe(true)
    expect(alarmShouldSound(waiting(7))).toBe(true)
  })

  it('stays silent with an empty queue, or when muted', () => {
    expect(alarmShouldSound(waiting(0))).toBe(false)
    expect(alarmShouldSound({ ordersWaiting: 3, alertsOn: false })).toBe(false)
  })

  // The bug: returning from /admin/dispatch mounted a fresh, suspended context, so the
  // loop rang into nothing until the operator toggled sound off then on.
  it('asks the module for a running context even when the loop was already running', () => {
    expect(alarmShouldSound(waiting(2))).toBe(true)
    // An existing loop must still be re-armed on mount, not trusted blindly.
    expect(incomingLoopAction({ ordersWaiting: 2, alertsOn: true, looping: false })).toBe('start')
    expect(incomingLoopAction({ ordersWaiting: 2, alertsOn: true, looping: true })).toBe('keep')
  })
})

describe('singleton AudioContext', () => {
  it('creates the context once, on the first gesture, and hands the same one back', () => {
    expect(getAudioContext()).toBeNull()
    unlockAudioFromGesture()
    unlockAudioFromGesture()
    expect(getAudioContext()).not.toBeNull()
    expect(created).toHaveLength(1)
  })

  it('is not unlocked until a gesture arrives', async () => {
    unlockAudio()
    expect(isAudioUnlocked()).toBe(false)
    unlockAudioFromGesture()
    await Promise.resolve()
    expect(isAudioUnlocked()).toBe(true)
    expect(created[0].resume).toHaveBeenCalled()
  })

  it('resumes a context the browser suspended, rather than creating another', async () => {
    unlockAudioFromGesture()
    const ctx = getAudioContext() as unknown as FakeContext
    await Promise.resolve()
    // The browser suspends it while the tab is hidden.
    ctx.state = 'suspended'
    // A focus or visibility return outside a gesture must not resume it...
    unlockAudio()
    expect(ctx.resume).toHaveBeenCalledTimes(1)
    // ...the next tap does.
    unlockAudioFromGesture()
    await Promise.resolve()
    expect(ctx.resume).toHaveBeenCalledTimes(2)
    expect(created).toHaveLength(1)
  })

  it('rolls the unlock back to false when resume is refused', async () => {
    vi.stubGlobal('window', { AudioContext: class { constructor() {
      const c = new FakeContext(); c.resume.mockRejectedValueOnce(new Error('not allowed')); created.push(c); return c
    } } })
    unlockAudioFromGesture()
    await Promise.resolve()
    await Promise.resolve()
    expect(isAudioUnlocked()).toBe(false)
  })

  it('survives a browser with no Web Audio at all', () => {
    vi.stubGlobal('window', {})
    resetAudioForTests()
    expect(() => unlockAudioFromGesture()).not.toThrow()
    expect(getAudioContext()).toBeNull()
    expect(isAudioUnlocked()).toBe(false)
  })
})

// The console flood on /ops, /kitchen and /driver/dashboard: every mount, poll and
// Realtime callback built or resumed an AudioContext before any gesture, and Chrome logs
// "The AudioContext was not allowed to start" each time. All three screens play through
// this module, so it is the one place to hold the line.
describe('no AudioContext before a user gesture', () => {
  function fakeWindow() {
    const win = new EventTarget() as EventTarget & Record<string, unknown>
    win.AudioContext = class { constructor() { const c = new FakeContext(); created.push(c); return c } }
    win.document = Object.assign(new EventTarget(), { visibilityState: 'visible' })
    return win
  }

  it('mount, polls, realtime cues and tab returns create nothing and play nothing', () => {
    const win = fakeWindow()
    vi.stubGlobal('window', win)
    const detach = attachGestureUnlock(win as unknown as Window)
    // What the boards do on mount and on every refresh before anyone has touched the page.
    unlockAudio()
    expect(fireCue('incoming')).toBe(false)
    expect(fireCue('preparing')).toBe(false)
    expect(fireTones(ALARM_PROFILES.preparing.tones, 0.2)).toBe(false)
    ;(win.document as EventTarget).dispatchEvent(new Event('visibilitychange'))
    // Not activation-triggering events either.
    win.dispatchEvent(new Event('touchstart'))
    win.dispatchEvent(new Event('pointerdown'))
    expect(created).toHaveLength(0)
    expect(audioBannerVisible(true)).toBe(true)
    detach()
  })

  it('the first real gesture creates exactly one context, then cues play', async () => {
    const win = fakeWindow()
    vi.stubGlobal('window', win)
    const detach = attachGestureUnlock(win as unknown as Window)
    win.dispatchEvent(new Event('click'))
    win.dispatchEvent(new Event('keydown'))
    expect(created).toHaveLength(1)
    await Promise.resolve()
    expect(isAudioUnlocked()).toBe(true)
    expect(fireCue('incoming')).toBe(true)
    detach()
  })

  it('Start Shift and the Sound toggle unlock from their own tap', () => {
    unlockAudioFromGesture()
    expect(created).toHaveLength(1)
  })

  it('the board pages never construct an AudioContext themselves', () => {
    for (const rel of ['app/kitchen/page.tsx', 'app/admin/dispatch/page.tsx', 'app/driver/dashboard/page.tsx', 'components/ops/OpsBoard.tsx', 'lib/driver/use-new-assignment-alert.ts']) {
      const src = readFileSync(join(process.cwd(), rel), 'utf8')
      expect(src, rel).not.toMatch(/new\s+(window\.)?(webkit)?AudioContext/)
    }
  })
})

describe('navigator.userActivation: transient activation only', () => {
  const activation = (isActive: boolean) =>
    vi.stubGlobal('navigator', { userActivation: { isActive, hasBeenActive: true } })

  it('an earlier gesture (sticky activation) is not enough to create or resume', () => {
    activation(false)
    unlockAudio()
    unlockAudioFromGesture()
    expect(fireCue('incoming')).toBe(false)
    expect(created).toHaveLength(0)
  })

  it('a non-activating key on the global listener creates nothing', () => {
    activation(false)
    const win = new EventTarget() as EventTarget & Record<string, unknown>
    win.AudioContext = class { constructor() { const c = new FakeContext(); created.push(c); return c } }
    win.document = Object.assign(new EventTarget(), { visibilityState: 'visible' })
    vi.stubGlobal('window', win)
    const detach = attachGestureUnlock(win as unknown as Window)
    win.dispatchEvent(new Event('keydown'))
    win.dispatchEvent(new Event('click'))
    expect(created).toHaveLength(0)
    detach()
  })

  it('creates during a live gesture, from any caller', () => {
    activation(true)
    unlockAudio()
    expect(created).toHaveLength(1)
  })

  it('a suspended context is only resumed during a live gesture', async () => {
    activation(true)
    unlockAudio()
    const ctx = created[0]
    await Promise.resolve()
    ctx.state = 'suspended'
    activation(false)
    unlockAudio()
    fireCue('preparing')
    expect(ctx.resume).toHaveBeenCalledTimes(1)
    activation(true)
    unlockAudio()
    expect(ctx.resume).toHaveBeenCalledTimes(2)
  })
})

describe('audioBannerVisible', () => {
  // Only a truly cold load shows the banner: no gesture in this tab yet. It disappears
  // on the first click.
  it('shows on a cold load before any gesture', () => {
    expect(audioBannerVisible(true)).toBe(true)
    expect(created).toHaveLength(0)
  })

  it('hides once a gesture has unlocked audio', async () => {
    unlockAudioFromGesture()
    await Promise.resolve()
    expect(audioBannerVisible(true)).toBe(false)
  })

  it('hides when the operator muted sound, and when audio is unavailable', () => {
    expect(audioBannerVisible(false)).toBe(false)
    vi.stubGlobal('window', {})
    resetAudioForTests()
    expect(audioBannerVisible(true)).toBe(false)
  })
})

describe('profiles stay distinct', () => {
  it('repeats INCOMING and never repeats PREPARING', () => {
    expect(ALARM_PROFILES.incoming.repeatMs).toBeGreaterThan(0)
    expect(ALARM_PROFILES.preparing.repeatMs).toBeNull()
  })

  it('maps order statuses to their cue', () => {
    expect(parseAlertCue('pending_approval')).toBe('incoming')
    expect(parseAlertCue('preparing')).toBe('preparing')
    expect(parseAlertCue('ready')).toBeNull()
  })
})
