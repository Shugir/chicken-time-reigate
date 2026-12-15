import { describe, it, expect, vi } from 'vitest'
import { createShift, type ShiftDeps } from './shift'

function fakeDoc() {
  const listeners = new Set<() => void>()
  const doc = {
    visibilityState: 'visible' as DocumentVisibilityState,
    addEventListener: vi.fn((_t: string, l: () => void) => { listeners.add(l) }),
    removeEventListener: vi.fn((_t: string, l: () => void) => { listeners.delete(l) }),
  }
  const setVisibility = (v: DocumentVisibilityState) => {
    doc.visibilityState = v
    listeners.forEach((l) => l())
  }
  return { doc, setVisibility, listeners }
}

function fakeWakeLock() {
  const sentinels: { released: boolean; release: () => Promise<void>; fire: () => void }[] = []
  const request = vi.fn(async () => {
    const handlers: (() => void)[] = []
    const s = {
      released: false,
      release: vi.fn(async () => { s.released = true }),
      addEventListener: (_t: 'release', l: () => void) => { handlers.push(l) },
      fire: () => { s.released = true; handlers.forEach((h) => h()) },
    }
    sentinels.push(s)
    return s
  })
  return { nav: { wakeLock: { request } } as unknown as Navigator, request, sentinels }
}

const flush = () => new Promise((r) => setTimeout(r, 0))

function setup(over: Partial<ShiftDeps> = {}) {
  const { doc, setVisibility, listeners } = fakeDoc()
  const wl = fakeWakeLock()
  const deps: ShiftDeps = { nav: wl.nav, doc: doc as unknown as ShiftDeps['doc'], unlockAudio: vi.fn(), chime: vi.fn(), ...over }
  return { shift: createShift(deps), deps, setVisibility, listeners, ...wl }
}

describe('Start Shift', () => {
  it('unlocks audio, plays the chime and holds a screen wake lock', async () => {
    const { shift, deps, request } = setup()
    expect(await shift.start()).toEqual({ on: true, wakeLock: 'held' })
    expect(deps.unlockAudio).toHaveBeenCalledTimes(1)
    expect(deps.chime).toHaveBeenCalledTimes(1)
    expect(request).toHaveBeenCalledWith('screen')
  })

  it('re-acquires the lock when the tab becomes visible again', async () => {
    const { shift, setVisibility, sentinels, request } = setup()
    await shift.start()
    // The browser drops the lock when the tab is hidden.
    setVisibility('hidden')
    sentinels[0].fire()
    expect(shift.state().wakeLock).toBe('waiting')
    setVisibility('visible')
    await flush()
    expect(request).toHaveBeenCalledTimes(2)
    expect(shift.state()).toEqual({ on: true, wakeLock: 'held' })
  })

  it('stop releases the lock and stops listening', async () => {
    const { shift, sentinels, listeners, request } = setup()
    await shift.start()
    expect(await shift.stop()).toEqual({ on: false, wakeLock: 'off' })
    expect(sentinels[0].release).toHaveBeenCalled()
    expect(listeners.size).toBe(0)
    // A later start asks again rather than reusing the released lock.
    await shift.start()
    expect(request).toHaveBeenCalledTimes(2)
  })

  it('without the Wake Lock API still turns sound on, quietly', async () => {
    const error = vi.spyOn(console, 'error')
    const { shift, deps } = setup({ nav: {} as Navigator })
    await expect(shift.start()).resolves.toEqual({ on: true, wakeLock: 'unsupported' })
    expect(deps.unlockAudio).toHaveBeenCalled()
    expect(error).not.toHaveBeenCalled()
    await expect(shift.stop()).resolves.toEqual({ on: false, wakeLock: 'off' })
  })

  it('a refused lock request is not an error; it retries on the next return', async () => {
    const { shift, request, setVisibility } = setup()
    request.mockRejectedValueOnce(new DOMException('denied', 'NotAllowedError'))
    expect(await shift.start()).toEqual({ on: true, wakeLock: 'waiting' })
    setVisibility('visible')
    await flush()
    expect(shift.state().wakeLock).toBe('held')
  })

  it('tapping again while on only re-plays the chime', async () => {
    const { shift, deps, request } = setup()
    await shift.start()
    await shift.start()
    expect(deps.chime).toHaveBeenCalledTimes(2)
    expect(request).toHaveBeenCalledTimes(1)
  })

  it('notifies subscribers on every change', async () => {
    const { shift } = setup()
    const seen: string[] = []
    shift.subscribe(() => seen.push(`${shift.state().on}:${shift.state().wakeLock}`))
    await shift.start()
    await shift.stop()
    expect(seen).toEqual(['true:waiting', 'true:held', 'false:off'])
  })
})
