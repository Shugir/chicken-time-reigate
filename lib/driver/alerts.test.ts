import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  DRIVER_NEW_ASSIGNMENT_TONES,
  DRIVER_VIBRATION_PATTERN,
  detectNewAssignments,
  newAssignmentMessage,
  vibrate,
} from './alerts'
import { fireTones, resetAudioForTests, unlockAudioFromGesture } from '@/lib/kitchen/audio'

describe('detectNewAssignments', () => {
  it('stays silent on the first load, whatever is already on the board', () => {
    // Arriving at the board, or coming back from the Maps tab, is not news.
    expect(detectNewAssignments({ current: ['a', 'b'], previous: null, alertsOn: true }))
      .toEqual({ added: [], shouldAlert: false })
    expect(detectNewAssignments({ current: [], previous: null, alertsOn: true }))
      .toEqual({ added: [], shouldAlert: false })
  })

  it('stays silent while a 12s poll returns the same orders', () => {
    const result = detectNewAssignments({ current: ['a', 'b'], previous: ['a', 'b'], alertsOn: true })
    expect(result.added).toEqual([])
    expect(result.shouldAlert).toBe(false)
  })

  it('alerts for exactly the ids that arrived', () => {
    const result = detectNewAssignments({ current: ['a', 'b', 'new-1'], previous: ['a', 'b'], alertsOn: true })
    expect(result.added).toEqual(['new-1'])
    expect(result.shouldAlert).toBe(true)
  })

  it('alerts once for several new ids, listing each', () => {
    const result = detectNewAssignments({ current: ['x', 'a', 'y'], previous: ['a'], alertsOn: true })
    expect(result.added).toEqual(['x', 'y'])
    expect(result.shouldAlert).toBe(true)
  })

  it('does not alert when a stop is completed and the list shrinks', () => {
    expect(detectNewAssignments({ current: ['a'], previous: ['a', 'b'], alertsOn: true }).shouldAlert).toBe(false)
    expect(detectNewAssignments({ current: [], previous: ['a'], alertsOn: true }).shouldAlert).toBe(false)
  })

  it('still reports the added ids while muted, so the caller can update its memory', () => {
    expect(detectNewAssignments({ current: ['a', 'b'], previous: ['a'], alertsOn: false }))
      .toEqual({ added: ['b'], shouldAlert: false })
  })

  it('is not confused by duplicates on the board', () => {
    expect(detectNewAssignments({ current: ['a', 'a'], previous: ['a'], alertsOn: true }).shouldAlert).toBe(false)
  })
})

describe('vibrate', () => {
  it('uses the supported pattern and reports the result', () => {
    const nav = { vibrate: vi.fn(() => true) }
    expect(vibrate(undefined, nav)).toBe(true)
    expect(nav.vibrate).toHaveBeenCalledWith([...DRIVER_VIBRATION_PATTERN])
  })

  it('skips quietly where the API is missing (iOS Safari) or unavailable', () => {
    expect(vibrate(undefined, {})).toBe(false)
    expect(vibrate(undefined, null)).toBe(false)
    expect(vibrate(undefined, undefined)).toBe(false)
  })

  it('never throws when the browser refuses', () => {
    const nav = { vibrate: vi.fn(() => { throw new Error('blocked') }) }
    expect(() => vibrate(undefined, nav)).not.toThrow()
    expect(vibrate(undefined, nav)).toBe(false)
  })
})

describe('newAssignmentMessage', () => {
  it('says how many arrived, never more', () => {
    expect(newAssignmentMessage(1)).toBe('New delivery assigned')
    expect(newAssignmentMessage(2)).toBe('2 new deliveries assigned')
    expect(newAssignmentMessage(0)).toBe('')
  })
})

describe('fireTones', () => {
  let created: { createOscillator: ReturnType<typeof vi.fn>; createGain: ReturnType<typeof vi.fn>; state: string }[] = []

  beforeEach(() => {
    created = []
    resetAudioForTests()
    vi.stubGlobal('window', {
      AudioContext: class {
        state = 'running'
        currentTime = 0
        destination = {}
        resume = vi.fn(async () => {})
        createOscillator = vi.fn(() => ({ type: 'sine', frequency: { value: 0 }, connect: vi.fn(), start: vi.fn(), stop: vi.fn() }))
        createGain = vi.fn(() => ({ gain: { setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() }, connect: vi.fn() }))
        constructor() { created.push(this) }
      },
    })
  })

  afterEach(() => { vi.unstubAllGlobals(); resetAudioForTests() })

  it('stays silent, creating nothing, until the driver has tapped the page', () => {
    expect(fireTones(DRIVER_NEW_ASSIGNMENT_TONES, 0.25)).toBe(false)
    expect(created).toHaveLength(0)
  })

  it('schedules one oscillator pair per tone on the shared context', () => {
    unlockAudioFromGesture()
    expect(fireTones(DRIVER_NEW_ASSIGNMENT_TONES, 0.25)).toBe(true)
    expect(created).toHaveLength(1)
    expect(created[0].createOscillator).toHaveBeenCalledTimes(DRIVER_NEW_ASSIGNMENT_TONES.length)
    expect(created[0].createGain).toHaveBeenCalledTimes(DRIVER_NEW_ASSIGNMENT_TONES.length)
    // Calling again reuses it rather than opening a second AudioContext.
    fireTones(DRIVER_NEW_ASSIGNMENT_TONES, 0.25)
    expect(created).toHaveLength(1)
  })

  it('fails silent with no Web Audio', () => {
    vi.stubGlobal('window', {})
    resetAudioForTests()
    expect(fireTones(DRIVER_NEW_ASSIGNMENT_TONES, 0.25)).toBe(false)
  })

  it('keeps the driver chime distinct from the kitchen cues', () => {
    expect(DRIVER_NEW_ASSIGNMENT_TONES).toHaveLength(2)
    expect(DRIVER_NEW_ASSIGNMENT_TONES[1].freq).toBeGreaterThan(DRIVER_NEW_ASSIGNMENT_TONES[0].freq)
  })
})
