'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { signInTo } from '@/lib/safe-next'
import { AlertTriangle, LogIn, WifiOff } from 'lucide-react'
import type { ConnectionStatus } from '@/lib/ops/keep-alive'
import { CONNECTION_STATUS_LABELS } from '@/lib/ops/keep-alive'

/**
 * The shared "is this screen actually live?" indicator for /kitchen, /admin/dispatch and
 * /driver, plus the two alert bars that must never be silent.
 *
 * The badge is deliberately tiny: it has to fit beside the existing header controls at
 * 375px without pushing the header into horizontal scroll, so below `sm` it is a dot with
 * an accessible name, and from `sm` it adds the word. Nothing here changes layout when it
 * is absent — callers drop it into a header that already wraps.
 */

const TONE: Record<ConnectionStatus, { dot: string; ring: string; text: string }> = {
  live: { dot: 'bg-emerald-500', ring: 'ring-emerald-500/25', text: 'text-emerald-400' },
  reconnecting: { dot: 'bg-amber-400', ring: 'ring-amber-400/25', text: 'text-amber-300' },
  offline: { dot: 'bg-red-500', ring: 'ring-red-500/25', text: 'text-red-400' },
}

function lastSyncedLabel(iso: number | null): string | null {
  if (!iso) return null
  const secs = Math.max(0, Math.floor((Date.now() - iso) / 1000))
  if (secs < 5) return 'just now'
  if (secs < 60) return `${secs}s ago`
  const mins = Math.floor(secs / 60)
  if (mins < 60) return `${mins}m ago`
  return `${Math.floor(mins / 60)}h ago`
}

export function LiveStatusBadge({
  status,
  lastSyncedAt,
  className = '',
}: {
  status: ConnectionStatus
  lastSyncedAt: number | null
  className?: string
}) {
  // Rendered on the client only after mount so the server and client agree, and so the
  // "12s ago" text keeps ticking without re-rendering the whole board.
  const [mounted, setMounted] = useState(false)
  const [, setTick] = useState(0)

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- hydration guard, renders nothing on the server
    setMounted(true)
    const t = setInterval(() => setTick((n) => n + 1), 5_000)
    return () => clearInterval(t)
  }, [])

  const tone = TONE[status]
  const label = CONNECTION_STATUS_LABELS[status]
  const synced = mounted ? lastSyncedLabel(lastSyncedAt) : null
  const title = synced ? `${label} · updated ${synced}` : label

  return (
    <span
      role="status"
      aria-live="polite"
      aria-label={`Connection: ${label}`}
      title={title}
      data-ops-live-status={status}
      className={`inline-flex items-center gap-1.5 rounded-lg bg-white/5 px-2 py-1 ring-1 ${tone.ring} ${className}`}
    >
      <span className={`w-2 h-2 rounded-full shrink-0 ${tone.dot} ${status === 'offline' ? '' : 'animate-pulse'}`} aria-hidden="true" />
      {/* The word is always shown: a bare dot reads as noise on a phone, and the whole
          point is that whoever walks past can tell Live from Offline at a glance. The
          pill is sized to fit a 375px header beside the existing controls. */}
      <span className={`text-[10px] font-black uppercase tracking-wide ${tone.text} whitespace-nowrap`}>
        {label}
      </span>
      {synced && (
        <span className="hidden md:inline text-[10px] text-white/35 tabular-nums whitespace-nowrap">
          {synced}
        </span>
      )}
    </span>
  )
}

/**
 * Top alert bar. Only rendered for the two states that genuinely need a human: the
 * network is gone, or the session can no longer be refreshed. A "Reconnecting" socket is
 * self-healing, so it shows in the pill and not as a banner.
 */
export function LiveStatusBar({
  status,
  sessionExpired,
  className = '',
}: {
  status: ConnectionStatus
  sessionExpired: boolean
  className?: string
}) {
  const pathname = usePathname()
  if (!sessionExpired && status !== 'offline') return null

  if (sessionExpired) {
    return (
      <div
        role="alert"
        data-ops-alert="session-expired"
        className={`flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 border-b border-red-500/40 bg-red-500/15 text-red-200 shrink-0 ${className}`}
      >
        <AlertTriangle size={14} className="shrink-0" aria-hidden="true" />
        <span className="text-xs font-bold">Session expired — Sign in to resume live updates</span>
        <Link
          href={signInTo(pathname)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-red-500 px-2.5 py-1 text-[11px] font-black text-white hover:bg-red-400 transition-colors"
        >
          <LogIn size={12} aria-hidden="true" />
          Sign in again
        </Link>
      </div>
    )
  }

  return (
    <div
      role="alert"
      data-ops-alert="offline"
      className={`flex items-center gap-3 px-4 py-2 border-b border-amber-400/30 bg-amber-400/10 text-amber-200 shrink-0 ${className}`}
    >
      <WifiOff size={14} className="shrink-0" aria-hidden="true" />
      <span className="text-xs font-bold">Connection lost — retrying automatically…</span>
    </div>
  )
}
