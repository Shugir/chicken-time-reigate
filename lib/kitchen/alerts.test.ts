import { describe, it, expect } from 'vitest'
import { ALARM_PROFILES, parseAlertCue, incomingLoopAction } from './alerts'

describe('ALARM_PROFILES', () => {
  it('uses two audibly distinct profiles', () => {
    const incoming = ALARM_PROFILES.incoming
    const preparing = ALARM_PROFILES.preparing
    // Different waveform throughout, so the two never sound like the same bell.
    const types = (p: typeof incoming) => new Set(p.tones.map((t) => t.type))
    expect([...types(incoming)]).toEqual(['square'])
    expect([...types(preparing)]).toEqual(['sine'])
    // Different opening pitch and no shared tone, so they cannot be confused.
    expect(incoming.tones[0].freq).not.toBe(preparing.tones[0].freq)
    const pitches = (p: typeof incoming) => p.tones.map((t) => t.freq)
    expect(preparing.tones.every((t) => !pitches(incoming).includes(t.freq))).toBe(true)
  })

  it('makes the incoming alarm longer and louder than the preparing chime', () => {
    const total = (tones: { dur: number }[]) => tones.reduce((s, t) => s + t.dur, 0)
    expect(total(ALARM_PROFILES.incoming.tones)).toBeGreaterThan(total(ALARM_PROFILES.preparing.tones))
    expect(ALARM_PROFILES.incoming.gain).toBeGreaterThan(ALARM_PROFILES.preparing.gain)
  })

  it('gives the incoming alarm a repeat interval of 4-5 seconds', () => {
    const repeat = ALARM_PROFILES.incoming.repeatMs
    expect(repeat).toBeGreaterThanOrEqual(4000)
    expect(repeat).toBeLessThanOrEqual(5000)
  })

  it('never loops the preparing chime', () => {
    expect(ALARM_PROFILES.preparing.repeatMs).toBeNull()
  })
})

describe('parseAlertCue', () => {
  it('treats a pending_approval order as an incoming cue', () => {
    expect(parseAlertCue('pending_approval')).toBe('incoming')
  })

  it('treats a preparing order as a preparing cue', () => {
    expect(parseAlertCue('preparing')).toBe('preparing')
  })

  it('ignores statuses nobody needs to hear', () => {
    for (const s of ['ready', 'dispatched', 'delivered', 'cancelled', 'pending', '']) {
      expect(parseAlertCue(s)).toBeNull()
    }
  })
})

describe('incomingLoopAction', () => {
  it('starts the loop when the first order arrives with alerts on', () => {
    expect(incomingLoopAction({ ordersWaiting: 1, alertsOn: true, looping: false })).toBe('start')
  })

  it('keeps the loop running while orders remain', () => {
    expect(incomingLoopAction({ ordersWaiting: 3, alertsOn: true, looping: true })).toBe('keep')
  })

  it('stops immediately when the last order is accepted or rejected', () => {
    expect(incomingLoopAction({ ordersWaiting: 0, alertsOn: true, looping: true })).toBe('stop')
  })

  it('stops immediately when alerts are muted', () => {
    expect(incomingLoopAction({ ordersWaiting: 2, alertsOn: false, looping: true })).toBe('stop')
  })

  it('resumes cleanly when alerts come back on with orders still waiting', () => {
    expect(incomingLoopAction({ ordersWaiting: 2, alertsOn: true, looping: false })).toBe('start')
  })

  it('does nothing at all when there is nothing to alert and nothing running', () => {
    expect(incomingLoopAction({ ordersWaiting: 0, alertsOn: false, looping: false })).toBe('none')
    expect(incomingLoopAction({ ordersWaiting: 0, alertsOn: true, looping: false })).toBe('none')
    expect(incomingLoopAction({ ordersWaiting: 2, alertsOn: false, looping: false })).toBe('none')
  })
})
