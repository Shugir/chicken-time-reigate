import { describe, it, expect, vi } from 'vitest'
import {
  createSyncSlot,
  isAuthFailure,
  refreshSessionFailure,
  runSynced,
  runWithSessionRecovery,
  SyncTimeoutError,
  type Refresher,
} from './session-recovery'

const ok = (body: unknown = {}) =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
const status = (code: number) => new Response(code === 204 ? null : '{}', { status: code })

/** A refresher stub shaped like supabase.auth.refreshSession, recording its calls. */
function refresher(succeeds: boolean) {
  const fn = vi.fn<Refresher>(async () =>
    succeeds
      ? ({ success: true, data: { session: { access_token: 'x' } } } as never)
      : ({ success: false, data: { session: null } } as never),
  )
  return fn
}

describe('runWithSessionRecovery — 401 costs one refresh, never a loop', () => {
  it('returns the response untouched when the first attempt succeeds', async () => {
    const refresh = refresher(true)
    const fetchFn = vi.fn(async () => ok({ orders: [] }))
    const res = await runWithSessionRecovery(fetchFn, refresh)
    expect(res.response.status).toBe(200)
    expect(res.sessionExpired).toBe(false)
    expect(refresh).not.toHaveBeenCalled()
    expect(fetchFn).toHaveBeenCalledTimes(1)
  })

  it('on 401 refreshes once and retries the same request', async () => {
    const refresh = refresher(true)
    const responses = [status(401), ok({ orders: [1] })]
    const fetchFn = vi.fn(async () => responses.shift()!)
    const res = await runWithSessionRecovery(fetchFn, refresh)
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(fetchFn).toHaveBeenCalledTimes(2)
    expect(res.response.status).toBe(200)
  })

  it('reports sessionExpired when the refresh itself fails, without retrying', async () => {
    const refresh = refresher(false)
    const fetchFn = vi.fn(async () => status(401))
    const res = await runWithSessionRecovery(fetchFn, refresh)
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(fetchFn).toHaveBeenCalledTimes(1)
    expect(res.sessionExpired).toBe(true)
  })

  it('reports sessionExpired when the retry is still 401 (refresh "succeeded" but token is dead)', async () => {
    const refresh = refresher(true)
    const fetchFn = vi.fn(async () => status(401))
    const res = await runWithSessionRecovery(fetchFn, refresh)
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(fetchFn).toHaveBeenCalledTimes(2)
    expect(res.sessionExpired).toBe(true)
  })

  it.each([200, 204, 403, 404, 500])('passes a %i through without refreshing', async (code) => {
    const refresh = refresher(true)
    const fetchFn = vi.fn(async () => status(code))
    const res = await runWithSessionRecovery(fetchFn, refresh)
    expect(res.sessionExpired).toBe(false)
    expect(refresh).not.toHaveBeenCalled()
    expect(res.response.status).toBe(code)
  })

  it('surfaces a thrown network error to the caller instead of pretending success', async () => {
    const refresh = refresher(true)
    const fetchFn = vi.fn(async () => { throw new Error('offline') })
    await expect(runWithSessionRecovery(fetchFn, refresh)).rejects.toThrow('offline')
    expect(refresh).not.toHaveBeenCalled()
  })
})

describe('isAuthFailure', () => {
  it('only 401 is an auth failure', () => {
    expect(isAuthFailure(401)).toBe(true)
    for (const code of [200, 403, 404, 500]) expect(isAuthFailure(code)).toBe(false)
  })
})

describe('refreshSessionFailure', () => {
  it('treats a thrown refresh as a failure', async () => {
    expect(await refreshSessionFailure(async () => { throw new Error('boom') })).toBe(true)
  })

  it('treats { success: false } or a missing session as a failure', async () => {
    expect(await refreshSessionFailure(async () => ({}) as never)).toBe(true)
    expect(await refreshSessionFailure(async () => ({ success: false, data: { session: null } }) as never)).toBe(true)
  })

  it('treats { success: true, session } as a success', async () => {
    expect(await refreshSessionFailure(async () => ({ success: true, data: { session: { access_token: 'x' } } }) as never)).toBe(false)
  })
})

describe('runSynced — one in-flight request at a time', () => {
  it('skips a second call while the first is still running', async () => {
    let release!: () => void
    const gate = new Promise<void>((r) => { release = r })
    const state = { inFlight: false, joined: 0, skipped: 0 }
    const task = vi.fn(async () => { await gate })

    const first = runSynced(state, task)
    const second = runSynced(state, task)
    const third = runSynced(state, task)
    expect(task).toHaveBeenCalledTimes(1)
    expect(state.skipped).toBe(2)

    const fourth = runSynced(state, task, { join: true })
    expect(state.joined).toBe(1)

    release()
    const [a, b, c, d] = await Promise.all([first, second, third, fourth])
    expect(a).toBe('ran')
    expect(b).toBe('skipped')
    expect(c).toBe('skipped')
    // The joined caller is satisfied by the request already in flight, so it is
    // skipped too — the important part is that no second request was started.
    expect(d).toBe('skipped')
    expect(task).toHaveBeenCalledTimes(1)
    expect(state.inFlight).toBe(false)
  })

  it('clears the in-flight flag when the task throws, so the next poll still runs', async () => {
    const state = { inFlight: false, joined: 0, skipped: 0 }
    const task = vi.fn(async () => { throw new Error('boom') })
    await expect(runSynced(state, task)).rejects.toThrow('boom')
    expect(state.inFlight).toBe(false)

    const retry = vi.fn(async () => {})
    await expect(runSynced(state, retry)).resolves.toBe('ran')
    expect(retry).toHaveBeenCalledTimes(1)
  })

  it('does not join when nothing is in flight', async () => {
    const state = { inFlight: false, joined: 0, skipped: 0 }
    const task = vi.fn(async () => {})
    await expect(runSynced(state, task, { join: true })).resolves.toBe('ran')
    expect(state.joined).toBe(0)
  })
})

describe('runSynced — a hung request cannot freeze the board', () => {
  it('times out, releases the slot, and the next poll runs', async () => {
    vi.useFakeTimers()
    try {
      const slot = createSyncSlot()
      const hung = runSynced(slot, () => new Promise<void>(() => {}), { timeoutMs: 1000 })
      const assertion = expect(hung).rejects.toBeInstanceOf(SyncTimeoutError)
      expect(slot.inFlight).toBe(true)
      await vi.advanceTimersByTimeAsync(1000)
      await assertion
      expect(slot.inFlight).toBe(false)
      const next = vi.fn(async () => {})
      await expect(runSynced(slot, next)).resolves.toBe('ran')
      expect(next).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('a fast request is untouched by the timeout', async () => {
    const slot = createSyncSlot()
    await expect(runSynced(slot, async () => {}, { timeoutMs: 1000 })).resolves.toBe('ran')
    expect(slot.inFlight).toBe(false)
  })
})
