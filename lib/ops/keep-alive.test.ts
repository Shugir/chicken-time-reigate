import { describe, it, expect } from 'vitest'
import {
  CHANNEL_STATUS_NEEDS_RESUBSCRIBE,
  CONNECTION_STATUS_LABELS,
  EARLY_REFRESH_AFTER_MS,
  MAX_BACKOFF_MS,
  nextBackoff,
  needsSessionRefresh,
  resolveConnectionStatus,
  shouldEarlyRefresh,
  isChannelHealthy,
  type ChannelStatus,
} from './keep-alive'

const NOW = 1_700_000_000_000

const status = (over: Partial<Parameters<typeof resolveConnectionStatus>[0]> = {}) =>
  resolveConnectionStatus({
    online: true,
    channel: 'SUBSCRIBED',
    lastSyncedAt: NOW - 1_000,
    lastSyncFailed: false,
    now: NOW,
    ...over,
  })

describe('nextBackoff — bounded exponential backoff', () => {
  it('follows 2s → 4s → 8s → 15s for the first four attempts', () => {
    expect([0, 1, 2, 3].map(nextBackoff)).toEqual([2_000, 4_000, 8_000, 15_000])
  })

  it('caps at 30s however many attempts have failed', () => {
    for (const attempt of [4, 5, 10, 50, 1_000]) {
      expect(nextBackoff(attempt)).toBe(MAX_BACKOFF_MS)
    }
    expect(MAX_BACKOFF_MS).toBe(30_000)
  })

  it('treats a negative or fractional attempt as the first one', () => {
    expect(nextBackoff(-5)).toBe(2_000)
    expect(nextBackoff(0.5)).toBe(2_000)
  })

  it('never returns a delay below the first step', () => {
    for (let attempt = -3; attempt < 40; attempt++) {
      expect(nextBackoff(attempt)).toBeGreaterThanOrEqual(2_000)
    }
  })
})

describe('resolveConnectionStatus', () => {
  it('is offline the moment the browser reports no network, whatever the channel says', () => {
    expect(status({ online: false })).toBe('offline')
    expect(status({ online: false, channel: 'SUBSCRIBED' })).toBe('offline')
    expect(status({ online: false, lastSyncedAt: NOW })).toBe('offline')
  })

  it('is live when online and subscribed with a successful sync', () => {
    expect(status()).toBe('live')
  })

  it('is reconnecting while the channel is still opening', () => {
    expect(status({ channel: 'CONNECTING', lastSyncedAt: null })).toBe('reconnecting')
  })

  it.each<ChannelStatus>(['TIMED_OUT', 'CLOSED', 'CHANNEL_ERROR'])(
    'is reconnecting when the channel reports %s',
    (channel) => {
      expect(status({ channel })).toBe('reconnecting')
    },
  )

  it('is reconnecting when online but nothing has ever synced', () => {
    expect(status({ lastSyncedAt: null })).toBe('reconnecting')
  })

  it('is reconnecting when the last sync failed, even on a subscribed channel', () => {
    expect(status({ lastSyncFailed: true })).toBe('reconnecting')
  })

  it('never reports live over a board that failed to load (403 / 500), socket or not', () => {
    // A permission error is not a transport error, but the board is empty either way:
    // the pill must not claim Live while the screen says "Failed to load".
    for (const channel of ['SUBSCRIBED', 'CONNECTING', 'CHANNEL_ERROR'] as ChannelStatus[]) {
      expect(status({ channel, lastSyncFailed: true })).toBe('reconnecting')
    }
  })

  it('returns to live once a later sync succeeds', () => {
    expect(status({ lastSyncFailed: false })).toBe('live')
  })

  it('ignores the clock: a stale timestamp is not by itself a reconnect', () => {
    // The safety-net poll and the channel between them decide freshness; a slow
    // poll must not flicker the pill to amber on a healthy socket.
    expect(status({ lastSyncedAt: NOW - 10 * 60_000 })).toBe('live')
  })
})

describe('isChannelHealthy / needs resubscribe', () => {
  it('treats only SUBSCRIBED as healthy', () => {
    expect(isChannelHealthy('SUBSCRIBED')).toBe(true)
    expect(isChannelHealthy('CONNECTING')).toBe(false)
    expect(isChannelHealthy('TIMED_OUT')).toBe(false)
  })

  it('resubscribes on every failure status but not on the healthy or opening ones', () => {
    expect(CHANNEL_STATUS_NEEDS_RESUBSCRIBE).toEqual(['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'])
    for (const s of CHANNEL_STATUS_NEEDS_RESUBSCRIBE) expect(isChannelHealthy(s)).toBe(false)
    expect(CHANNEL_STATUS_NEEDS_RESUBSCRIBE).not.toContain('SUBSCRIBED')
    expect(CHANNEL_STATUS_NEEDS_RESUBSCRIBE).not.toContain('CONNECTING')
  })
})

describe('needsSessionRefresh', () => {
  it('only a 401 asks for a session refresh', () => {
    expect(needsSessionRefresh(401)).toBe(true)
    for (const code of [200, 204, 400, 403, 404, 429, 500, 503]) {
      expect(needsSessionRefresh(code)).toBe(false)
    }
  })
})

describe('shouldEarlyRefresh — proactive refresh after a long pause', () => {
  it('refreshes coming back online after more than five minutes hidden', () => {
    expect(shouldEarlyRefresh({ online: true, hiddenForMs: 6 * 60_000 })).toBe(true)
  })

  it('does not refresh for a short app switch', () => {
    expect(shouldEarlyRefresh({ online: true, hiddenForMs: 30_000 })).toBe(false)
    expect(EARLY_REFRESH_AFTER_MS).toBe(5 * 60_000)
  })

  it('does not refresh while offline or when the hidden time is unknown', () => {
    expect(shouldEarlyRefresh({ online: false, hiddenForMs: 60 * 60_000 })).toBe(false)
    expect(shouldEarlyRefresh({ online: true, hiddenForMs: null })).toBe(false)
  })
})

describe('CONNECTION_STATUS_LABELS', () => {
  it('gives every status a short, human label', () => {
    expect(CONNECTION_STATUS_LABELS).toEqual({
      live: 'Live',
      reconnecting: 'Reconnecting',
      offline: 'Offline',
    })
  })
})
