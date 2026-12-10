'use client'

// Keeps an operational screen (/kitchen, /admin/dispatch, /driver) genuinely live for an
// 8–12 hour shift.
//
// The screens keep fetching and rendering their own data — nothing about the boards,
// alarms, packing views or layout changes here. This hook only decides *when* that
// fetching happens, and adds what a screen cannot do for itself:
//
//   1. a safety-net poll, so a silently dead WebSocket can never strand the board;
//   2. real resubscribe / resync / session recovery, so a dropped socket, a phone locked
//      on the way to Google Maps, a Wi-Fi → 4G handover or an expired token all heal
//      without anyone touching the screen.
//
// Every rule lives in a pure helper beside this file and is unit-tested there:
//   keep-alive.ts        backoff, connection status
//   session-recovery.ts  401 → one refresh → one retry, and the in-flight slot
//   wake-lock.ts         screen wake lock lifecycle
//   ops-listener.ts      online/offline/visible coalescing

import { useCallback, useEffect, useRef, useState } from 'react'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { supabase } from '@/lib/supabase-browser'
import {
  nextBackoff,
  resolveConnectionStatus,
  shouldEarlyRefresh,
  type ChannelStatus,
  type ConnectionStatus,
} from './keep-alive'
import { createSyncSlot, runSynced } from './session-recovery'
import { shouldReactTo, type ReactorEvent } from './ops-listener'
import {
  createWakeLockController,
  wakeLockSupported,
  type WakeLockSentinelLike,
} from './wake-lock'

/** How often the fallback poll runs while the tab is online and visible. */
export const SAFETY_POLL_MS = 12_000

/** Two triggers at once (visible + online) resync once. */
const RESYNC_DEBOUNCE_MS = 400

export interface KeepAliveChannelSpec {
  /** Unique per screen and target, e.g. `driver-orders-<id>`. */
  name: string
  /** Builds the unsubscribed channel; the hook subscribes and tears it down. */
  create: () => RealtimeChannel
}

/**
 * A `fetch` that heals an expired token: on 401 it refreshes once and retries once.
 * Any other status, and any thrown network error, is handed straight back.
 */
export type AuthorizedFetcher = (input: string, init?: RequestInit) => Promise<Response>

export interface OpsKeepAliveOptions {
  /** Pause polling and resync while the screen has nothing to load yet. */
  enabled?: boolean
  /** The channel for this screen, or null to run poll-only. */
  channel?: KeepAliveChannelSpec | null
  /** Re-acquire a screen wake lock while mounted. */
  wakeLock?: boolean
  /**
   * Receives the 401-healing fetch once, for screens whose own load path should use it.
   * Called exactly once per mount with a stable function.
   */
  onAuthorizedFetch?: (authorized: AuthorizedFetcher) => void
}

export interface OpsKeepAlive {
  status: ConnectionStatus
  /** Epoch ms of the last successful sync, or null. */
  lastSyncedAt: number | null
  /** True once the session can no longer be refreshed — show the sign-in banner. */
  sessionExpired: boolean
  /** Resync now, bypassing the poll interval. Backs every existing Refresh button. */
  syncNow: () => Promise<void>
  /** Called by a screen when its own fetch succeeded. */
  noteSynced: () => void
  /** Called by a screen when its own fetch failed. */
  noteSyncFailed: () => void
  /** Wake lock currently held (diagnostics and tests). */
  wakeLockHeld: boolean
}

export function useOpsKeepAlive(
  sync: () => Promise<void>,
  opts: OpsKeepAliveOptions = {},
): OpsKeepAlive {
  const { enabled = true, channel, wakeLock = true, onAuthorizedFetch } = opts
  const channelName = channel?.name ?? null

  const [status, setStatus] = useState<ConnectionStatus>('reconnecting')
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null)
  const [sessionExpired, setSessionExpired] = useState(false)
  const [wakeLockHeld, setWakeLockHeld] = useState(false)

  // Refs mirror state for listeners and socket callbacks, which never re-register.
  const onlineRef = useRef(true)
  const channelStatusRef = useRef<ChannelStatus>('CONNECTING')
  const lastSyncedRef = useRef<number | null>(null)
  const lastSyncFailedRef = useRef(true)
  const hiddenSinceRef = useRef<number | null>(null)
  const expiredRef = useRef(false)
  const slotRef = useRef(createSyncSlot())
  const syncRef = useRef(sync)
  const enabledRef = useRef(enabled)
  // Everything the channel effect needs that must not re-run it.
  const channelRef = useRef(channel)
  const onAuthorizedFetchRef = useRef(onAuthorizedFetch)

  useEffect(() => { syncRef.current = sync }, [sync])
  useEffect(() => { enabledRef.current = enabled }, [enabled])
  useEffect(() => { channelRef.current = channel })
  useEffect(() => { onAuthorizedFetchRef.current = onAuthorizedFetch })

  const recompute = useCallback(() => {
    setStatus(resolveConnectionStatus({
      online: onlineRef.current,
      channel: channelStatusRef.current,
      lastSyncedAt: lastSyncedRef.current,
      lastSyncFailed: lastSyncFailedRef.current,
      now: Date.now(),
    }))
  }, [])

  const noteSynced = useCallback(() => {
    lastSyncedRef.current = Date.now()
    lastSyncFailedRef.current = false
    setLastSyncedAt(lastSyncedRef.current)
    recompute()
  }, [recompute])

  const noteSyncFailed = useCallback(() => {
    lastSyncFailedRef.current = true
    recompute()
  }, [recompute])

  const markExpired = useCallback(() => {
    expiredRef.current = true
    setSessionExpired(true)
  }, [])

  const refreshSession = useCallback(async (): Promise<boolean> => {
    try {
      const { data, error } = await supabase.auth.refreshSession()
      const ok = !error && Boolean(data?.session)
      if (!ok) {
        markExpired()
      } else if (expiredRef.current) {
        expiredRef.current = false
        setSessionExpired(false)
      }
      return ok
    } catch {
      markExpired()
      return false
    }
  }, [markExpired])

  /** The single place a sync happens. */
  const attempt = useCallback(async () => {
    if (!enabledRef.current) return
    await syncRef.current()
    noteSynced()
  }, [noteSynced])

  // A timed-out or failed sync releases the slot and marks the board stale.
  const runSync = useCallback(async () => {
    await runSynced(slotRef.current, attempt).catch(noteSyncFailed)
  }, [attempt, noteSyncFailed])

  const syncNow = useCallback(async () => {
    await runSynced(slotRef.current, attempt, { join: true }).catch(noteSyncFailed)
  }, [attempt, noteSyncFailed])

  // ── Debounced resync ───────────────────────────────────────────────────────

  const resyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const requestResync = useCallback(() => {
    if (resyncTimerRef.current) clearTimeout(resyncTimerRef.current)
    resyncTimerRef.current = setTimeout(() => {
      resyncTimerRef.current = null
      void runSync()
    }, RESYNC_DEBOUNCE_MS)
  }, [runSync])

  // ── Long-shift auth: the screen's own fetches, healed on 401 ────────────────

  const authorizedFetch = useCallback<AuthorizedFetcher>(async (input, init) => {
    let res = await fetch(input, init)
    if (res.status !== 401) return res
    if (!(await refreshSession())) return res
    res = await fetch(input, init)
    if (res.status === 401) markExpired()
    return res
  }, [refreshSession, markExpired])

  useEffect(() => {
    onAuthorizedFetchRef.current?.(authorizedFetch)
  }, [authorizedFetch])

  // ── Network + visibility ───────────────────────────────────────────────────

  const lastEventRef = useRef<ReactorEvent | null>(null)

  useEffect(() => {
    if (typeof window === 'undefined') return
    onlineRef.current = navigator.onLine
    void runSync()

    function react(event: ReactorEvent) {
      if (!shouldReactTo(event, lastEventRef.current)) return
      lastEventRef.current = event
      recompute()
      const hiddenFor = hiddenSinceRef.current === null ? null : Date.now() - hiddenSinceRef.current
      if (shouldEarlyRefresh({ online: event === 'online', hiddenForMs: hiddenFor })) {
        void refreshSession()
      }
      requestResync()
    }

    const onOnline = () => { onlineRef.current = true; react('online') }
    const onOffline = () => { onlineRef.current = false; react('offline') }
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        hiddenSinceRef.current = Date.now()
        // Forget the last 'visible', or every wake-up after the first would be coalesced
        // away and an unlocked phone would show the board as it was when locked.
        lastEventRef.current = null
        return
      }
      hiddenSinceRef.current = null
      react('visible')
    }
    // Switching back from Maps or another app can fire focus without a visibility change.
    const onFocus = () => requestResync()

    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('focus', onFocus)

    return () => {
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
      document.removeEventListener('visibilitychange', onVisibility)
      if (resyncTimerRef.current) clearTimeout(resyncTimerRef.current)
    }
  }, [recompute, requestResync, refreshSession, runSync])

  // ── Safety-net poll ────────────────────────────────────────────────────────

  useEffect(() => {
    if (typeof window === 'undefined') return
    const timer = setInterval(() => {
      if (!navigator.onLine) return
      if (document.visibilityState !== 'visible') return
      void runSync()
    }, SAFETY_POLL_MS)
    return () => clearInterval(timer)
  }, [runSync])

  // ── Realtime channel with real reconnect ───────────────────────────────────

  useEffect(() => {
    if (typeof window === 'undefined' || !channelName) return

    let disposed = false
    let attemptCount = 0
    let retryTimer: ReturnType<typeof setTimeout> | null = null
    let current: RealtimeChannel | null = null
    /** Set when a resubscribe follows a drop, so its SUBSCRIBED triggers a resync. */
    let wasRecovering = false

    function teardown() {
      const ch = current
      current = null
      if (ch) {
        try { supabase.removeChannel(ch) } catch { /* already gone */ }
      }
    }

    function scheduleResubscribe() {
      if (retryTimer) clearTimeout(retryTimer)
      wasRecovering = true
      // Bounded backoff, reset to the first step by a successful subscribe.
      const delay = nextBackoff(attemptCount++)
      retryTimer = setTimeout(() => {
        if (!disposed) subscribe()
      }, delay)
    }

    function subscribe() {
      if (disposed) return
      const spec = channelRef.current
      // The channel was disabled between scheduling and firing.
      if (!spec || spec.name !== channelName) return
      teardown()
      const ch = spec.create()
      current = ch
      ch.subscribe((next) => {
        if (disposed || current !== ch) return
        channelStatusRef.current = next as ChannelStatus

        if (next === 'SUBSCRIBED') {
          attemptCount = 0
          if (wasRecovering) {
            wasRecovering = false
            requestResync()
          } else {
            recompute()
          }
          return
        }

        if (next === 'CHANNEL_ERROR' || next === 'TIMED_OUT' || next === 'CLOSED') {
          // Never tear a channel down from inside the callback it is dispatching: it is
          // mid-dispatch. Defer one turn, then replace it.
          setTimeout(() => {
            if (disposed || current !== ch) return
            channelStatusRef.current = next as ChannelStatus
            recompute()
            scheduleResubscribe()
          }, 0)
        } else {
          recompute()
        }
      })
    }

    subscribe()

    return () => {
      disposed = true
      if (retryTimer) clearTimeout(retryTimer)
      teardown()
    }
  }, [channelName, recompute, requestResync])

  // ── Screen wake lock ───────────────────────────────────────────────────────

  useEffect(() => {
    if (typeof window === 'undefined' || !wakeLock) return
    if (!wakeLockSupported(navigator)) return

    let disposed = false
    const controller = createWakeLockController(
      {
        getVisibility: () => document.visibilityState,
        request: () => (navigator as unknown as {
          wakeLock: { request: (t: 'screen') => Promise<WakeLockSentinelLike> }
        }).wakeLock.request('screen'),
      },
      () => {
        // The browser dropped it (page hidden): re-acquire when we are shown again.
        if (document.visibilityState === 'visible') void controller.acquire()
      },
    )

    const acquire = () => {
      void controller.acquire().then((held) => {
        if (!disposed) setWakeLockHeld(held)
      })
    }

    acquire()
    const onVisible = () => { if (document.visibilityState === 'visible') acquire() }
    document.addEventListener('visibilitychange', onVisible)

    return () => {
      disposed = true
      document.removeEventListener('visibilitychange', onVisible)
      void controller.release().finally(() => setWakeLockHeld(false))
    }
  }, [wakeLock])

  return { status, lastSyncedAt, sessionExpired, syncNow, noteSynced, noteSyncFailed, wakeLockHeld }
}

export type { ConnectionStatus }
