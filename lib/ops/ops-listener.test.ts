import { describe, it, expect } from 'vitest'
import { shouldReactTo, type ReactorEvent } from './ops-listener'

describe('shouldReactTo — coalescing network/visibility triggers', () => {
  it('always reacts to the first event', () => {
    for (const ev of ['online', 'offline', 'visible'] as ReactorEvent[]) {
      expect(shouldReactTo(ev, null)).toBe(true)
    }
  })

  it('reacts to a genuine offline → online transition', () => {
    expect(shouldReactTo('online', 'offline')).toBe(true)
  })

  it('ignores a burst of repeated online events (some browsers fire several)', () => {
    expect(shouldReactTo('online', 'online')).toBe(false)
  })

  it('ignores a repeated visible event in the same second', () => {
    expect(shouldReactTo('visible', 'visible')).toBe(false)
  })

  it('reacts to coming back visible after a spell hidden', () => {
    // The previous reaction was the first render (null) — the tab was hidden in between.
    expect(shouldReactTo('visible', null)).toBe(true)
    expect(shouldReactTo('visible', 'offline')).toBe(true)
  })

  it('reacts to every offline event, even repeated, so the banner is immediate', () => {
    expect(shouldReactTo('offline', 'offline')).toBe(true)
  })
})
