import { describe, it, expect, vi } from 'vitest'
import {
  createWakeLockController,
  wakeLockSupported,
  type WakeLockDeps,
  type WakeLockSentinelLike,
} from './wake-lock'

/** A sentinel that records its release and can fire its own `release` event. */
function fakeSentinel() {
  const listeners: Array<() => void> = []
  const sentinel: WakeLockSentinelLike & { fireRelease: () => void } = {
    released: false,
    release: vi.fn(async () => { sentinel.released = true }),
    addEventListener: (_type, listener) => { listeners.push(listener) },
    fireRelease: () => {
      sentinel.released = true
      for (const l of listeners) l()
    },
  }
  return sentinel
}

function deps(over: Partial<WakeLockDeps> = {}) {
  const visibility = { value: 'visible' as DocumentVisibilityState }
  const sentinels: Array<ReturnType<typeof fakeSentinel>> = []
  const d: WakeLockDeps = {
    getVisibility: () => visibility.value,
    request: vi.fn(async () => {
      const s = fakeSentinel()
      sentinels.push(s)
      return s
    }),
    ...over,
  }
  return { d, visibility, sentinels }
}

describe('wakeLockSupported', () => {
  it('is false when the API is missing or not a function', () => {
    expect(wakeLockSupported(undefined)).toBe(false)
    expect(wakeLockSupported({} as Navigator)).toBe(false)
    expect(wakeLockSupported({ wakeLock: {} } as unknown as Navigator)).toBe(false)
  })

  it('is true when navigator.wakeLock.request exists', () => {
    expect(wakeLockSupported({ wakeLock: { request: () => {} } } as unknown as Navigator)).toBe(true)
  })
})

describe('createWakeLockController', () => {
  it('acquires on demand and reports it holds the lock', async () => {
    const { d } = deps()
    const c = createWakeLockController(d)
    await expect(c.acquire()).resolves.toBe(true)
    expect(c.isHeld()).toBe(true)
    expect(d.request).toHaveBeenCalledTimes(1)
  })

  it('does not request a second lock when one is already held', async () => {
    const { d } = deps()
    const c = createWakeLockController(d)
    await c.acquire()
    await c.acquire()
    expect(d.request).toHaveBeenCalledTimes(1)
  })

  it('releases on unmount', async () => {
    const { d, sentinels } = deps()
    const c = createWakeLockController(d)
    await c.acquire()
    await c.release()
    expect(sentinels[0].release).toHaveBeenCalledTimes(1)
    expect(c.isHeld()).toBe(false)
  })

  it('release with nothing held is a no-op, not a throw', async () => {
    const { d } = deps()
    const c = createWakeLockController(d)
    await expect(c.release()).resolves.toBeUndefined()
    expect(d.request).not.toHaveBeenCalled()
  })

  it('does not request a lock while the page is hidden', async () => {
    const { d, visibility } = deps()
    visibility.value = 'hidden'
    const c = createWakeLockController(d)
    await expect(c.acquire()).resolves.toBe(false)
    expect(d.request).not.toHaveBeenCalled()
  })

  it('re-acquires when the page becomes visible again after a system release', async () => {
    const { d, sentinels, visibility } = deps()
    const onReleased = vi.fn()
    const c = createWakeLockController(d, onReleased)

    await c.acquire()
    visibility.value = 'hidden'
    sentinels[0].fireRelease() // the browser drops it on backgrounding
    expect(c.isHeld()).toBe(false)
    expect(onReleased).toHaveBeenCalledTimes(1)

    visibility.value = 'visible'
    await c.acquire()
    expect(d.request).toHaveBeenCalledTimes(2)
    expect(c.isHeld()).toBe(true)
  })

  it('stops re-acquiring once released, even if a release event arrives late', async () => {
    const { d, sentinels } = deps()
    const onReleased = vi.fn()
    const c = createWakeLockController(d, onReleased)
    await c.acquire()
    await c.release()
    sentinels[0].fireRelease()
    expect(onReleased).not.toHaveBeenCalled()
    await expect(c.acquire()).resolves.toBe(false)
    expect(d.request).toHaveBeenCalledTimes(1)
  })

  it('handles a denied request gracefully', async () => {
    const { d } = deps({ request: async () => { throw new Error('NotAllowedError') } })
    const c = createWakeLockController(d)
    await expect(c.acquire()).resolves.toBe(false)
    expect(c.isHeld()).toBe(false)
  })

  it('hands back a lock that arrives after unmount instead of leaking it', async () => {
    let resolveRequest!: (s: WakeLockSentinelLike) => void
    const late = fakeSentinel()
    const { d } = deps({ request: () => new Promise((r) => { resolveRequest = r }) })
    const c = createWakeLockController(d)
    const pending = c.acquire()
    await c.release()
    resolveRequest(late)
    await expect(pending).resolves.toBe(false)
    expect(late.release).toHaveBeenCalledTimes(1)
    expect(c.isHeld()).toBe(false)
  })

  it('ignores a second acquire while the first request is still pending', async () => {
    let resolveRequest!: (s: WakeLockSentinelLike) => void
    let requests = 0
    const { d } = deps({
      request: () => { requests++; return new Promise<WakeLockSentinelLike>((r) => { resolveRequest = r }) },
    })
    const c = createWakeLockController(d)
    const first = c.acquire()
    await expect(c.acquire()).resolves.toBe(false)
    resolveRequest(fakeSentinel())
    await expect(first).resolves.toBe(true)
    expect(requests).toBe(1)
  })
})
