'use client'

// "Push On / Push Off" for the staff apps and "Get live order updates" for customers.
// Distinct from the Sound toggle: sound rings in the open tab, push reaches the device
// when the app is closed. Renders nothing when this browser or server cannot do push
// (no VAPID keys yet, no service worker in dev), and a calm hint on iOS Safari, where
// alerts only work once the site is added to the Home Screen.

import { useEffect, useState } from 'react'
import { Bell, BellOff, BellRing, X } from 'lucide-react'
import { currentInstallPlatform } from '@/lib/pwa/install-platform'
import { disablePush, enablePush, pushSupported, readPushState, type PushState } from '@/lib/pwa/push-client'
import type { PushRole } from '@/lib/pwa/push-subscription'

type View = PushState | 'loading' | 'ios-hint' | 'busy'

const STAFF = 'h-11 min-w-11 px-3 inline-flex items-center justify-center gap-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 disabled:opacity-60'

export function PushToggleButton({ role, orderId, variant = 'staff', compact = false }: {
  role: PushRole
  /** Customer only: the order these updates are for. */
  orderId?: string
  variant?: 'staff' | 'sidebar' | 'customer'
  /** Staff variant, icon only: keeps a crowded phone header on one row. */
  compact?: boolean
}) {
  const [view, setView] = useState<View>('loading')
  const [error, setError] = useState(false)
  const [blockedHintOpen, setBlockedHintOpen] = useState(false)

  // Escape closes the "blocked" hint.
  useEffect(() => {
    if (!blockedHintOpen) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setBlockedHintOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [blockedHintOpen])

  useEffect(() => {
    let live = true
    if (!pushSupported()) {
      // Promise tick, not a synchronous set in the effect body.
      void Promise.resolve().then(() => { if (live) setView(currentInstallPlatform() === 'ios' ? 'ios-hint' : 'unavailable') })
    } else {
      void readPushState(role, orderId).then((s) => { if (live) setView(s) })
    }
    return () => { live = false }
  }, [role, orderId])

  if (view === 'loading' || view === 'unavailable') return null

  if (view === 'ios-hint') {
    return (
      <p className={variant === 'customer' ? 'text-xs text-zinc-500 dark:text-white/50' : 'text-[11px] text-white/45 leading-snug max-w-[16rem]'}>
        Add to Home Screen first to enable alerts.
      </p>
    )
  }

  const on = view === 'on'
  async function toggle() {
    // Blocked (settings, or Incognito, where Chrome denies notifications outright): the
    // browser will not even ask again, so explain where to fix it instead.
    if (view === 'blocked') {
      setBlockedHintOpen((v) => !v)
      return
    }
    setError(false)
    setView('busy')
    const next = on ? await disablePush(role, orderId) : await enablePush(role, orderId)
    if (next === 'error') {
      setError(true)
      setView(on ? 'on' : 'off')
    } else {
      setView(next)
    }
  }

  const blocked = view === 'blocked'
  const busy = view === 'busy'
  const hint = blocked ? 'Notifications are blocked in this browser. Tap for help.' : undefined
  const errorNote = error && <span role="status" className="text-[11px] text-red-400">Couldn’t change alerts. Try again.</span>
  const blockedHint = blockedHintOpen && (
    <div
      role="status"
      className="fixed inset-x-4 bottom-4 z-[400] mx-auto flex max-w-sm items-start gap-2 rounded-xl border border-white/12 bg-[#171515] p-3 pl-4 text-left text-sm text-white/85 shadow-2xl"
    >
      <p className="flex-1 py-2 leading-snug">
        Notifications are blocked by this browser (or Incognito mode). Open a normal window or allow notifications in Site Settings.
      </p>
      <button
        type="button"
        onClick={() => setBlockedHintOpen(false)}
        aria-label="Dismiss"
        className="h-11 w-11 shrink-0 inline-flex items-center justify-center rounded-lg text-white/60 hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
      >
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  )

  if (variant === 'customer') {
    return (
      <div className="flex flex-col items-center gap-1">
        <button
          type="button"
          onClick={toggle}
          disabled={busy}
          aria-pressed={on}
          title={hint}
          className="min-h-11 px-4 inline-flex items-center gap-2 rounded-xl border border-black/10 dark:border-white/12 text-sm font-semibold text-zinc-700 dark:text-white/80 hover:bg-black/5 dark:hover:bg-white/5 transition-colors disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red"
        >
          {on ? <BellRing size={16} aria-hidden="true" /> : <Bell size={16} aria-hidden="true" />}
          {blocked ? 'Notifications blocked' : on ? 'Live updates on' : 'Get live order updates'}
        </button>
        {errorNote}
        {blockedHint}
      </div>
    )
  }

  const label = blocked ? 'Push Blocked' : on ? 'Push On' : 'Push Off'
  const className = variant === 'sidebar'
    ? `w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red disabled:opacity-60 ${on ? 'text-sky-300 hover:bg-zinc-900' : 'text-zinc-500 hover:text-zinc-200 hover:bg-zinc-900'}`
    : `${STAFF} ${compact ? 'w-11 px-0' : ''} ${on ? 'bg-sky-500/20 text-sky-300 hover:bg-sky-500/30' : 'bg-white/10 text-white/60 hover:bg-white/20 hover:text-white'}`

  return (
    <>
      <button
        type="button"
        onClick={toggle}
        disabled={busy}
        aria-pressed={on}
        aria-label={blocked ? 'Push alerts blocked. Tap for how to allow them.' : on ? 'Push alerts on. Tap to turn off.' : 'Push alerts off. Tap to turn on.'}
        aria-expanded={blocked ? blockedHintOpen : undefined}
        title={hint ?? 'Alerts on this device even when the app is closed'}
        data-push-toggle={on ? 'on' : 'off'}
        className={className}
      >
        {on ? <BellRing size={variant === 'sidebar' ? 16 : 14} aria-hidden="true" /> : <BellOff size={variant === 'sidebar' ? 16 : 14} aria-hidden="true" />}
        {!compact && label}
      </button>
      {errorNote}
      {blockedHint}
    </>
  )
}
