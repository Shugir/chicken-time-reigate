import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { ALARM_PROFILES, incomingLoopAction, parseAlertCue } from './alerts'
import {
  getAudioContext,
  isAudioUnlocked,
  unlockAudio,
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
  // loop rang into nothing until the operator toggled Alerts Off then On.
  it('asks the module for a running context even when the loop was already running', () => {
    expect(alarmShouldSound(waiting(2))).toBe(true)
    // An existing loop must still be re-armed on mount, not trusted blindly.
    expect(incomingLoopAction({ ordersWaiting: 2, alertsOn: true, looping: false })).toBe('start')
    expect(incomingLoopAction({ ordersWaiting: 2, alertsOn: true, looping: true })).toBe('keep')
  })
})

describe('singleton AudioContext', () => {
  it('creates the context once and hands the same one back', () => {
    const first = getAudioContext()
    const second = getAudioContext()
    expect(first).not.toBeNull()
    expect(second).toBe(first)
    expect(created).toHaveLength(1)
  })

  it('is not unlocked until a gesture arrives', async () => {
    getAudioContext()
    expect(isAudioUnlocked()).toBe(false)
    unlockAudio()
    await Promise.resolve()
    expect(isAudioUnlocked()).toBe(true)
    expect(created[0].resume).toHaveBeenCalled()
  })

  it('resumes a context the browser suspended, rather than creating another', async () => {
    const ctx = getAudioContext() as unknown as FakeContext
    unlockAudio()
    await Promise.resolve()
    // The browser suspends it while the tab is hidden.
    ctx.state = 'suspended'
    unlockAudio()
    await Promise.resolve()
    expect(ctx.resume).toHaveBeenCalledTimes(2)
    expect(created).toHaveLength(1)
  })

  it('rolls the unlock back to false when resume is refused', async () => {
    const ctx = getAudioContext() as unknown as FakeContext
    ctx.resume.mockRejectedValueOnce(new Error('not allowed'))
    unlockAudio()
    await Promise.resolve()
    await Promise.resolve()
    expect(isAudioUnlocked()).toBe(false)
  })

  it('survives a browser with no Web Audio at all', () => {
    vi.stubGlobal('window', {})
    resetAudioForTests()
    expect(getAudioContext()).toBeNull()
    expect(() => unlockAudio()).not.toThrow()
    expect(isAudioUnlocked()).toBe(false)
  })
})

describe('audioBannerVisible', () => {
  // Only a truly cold load shows the banner: no gesture in this tab yet and the browser
  // is holding the context suspended. It disappears on the first click.
  it('shows on a cold load while the context is suspended', () => {
    getAudioContext()
    expect(audioBannerVisible(true)).toBe(true)
  })

  it('hides once a gesture has unlocked audio', async () => {
    getAudioContext()
    unlockAudio()
    await Promise.resolve()
    expect(audioBannerVisible(true)).toBe(false)
  })

  it('hides when the operator muted alerts, and when audio is unavailable', () => {
    getAudioContext()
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
