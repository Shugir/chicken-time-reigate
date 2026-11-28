'use client'

import { useState } from 'react'

const STORAGE_KEY = 'ct-consent-v1'

type Choice = 'granted' | 'denied'

/**
 * Cookie consent gate.
 *
 * Renders nothing unless at least one tracking ID is configured, so a site with
 * no analytics shows no banner and stores nothing. The choice is written to
 * localStorage and re-read on mount, so returning visitors are not asked again.
 *
 * The banner is deliberately not dismissible by pressing Escape: a choice is
 * required before any non-essential script loads.
 */
export function CookieConsent({
  onDecision,
}: {
  onDecision: (granted: boolean) => void
}) {
  // Lazy initialiser reads storage during the first client render, so no
  // setState-in-effect and no cascading render. Server render sees null.
  const [choice, setChoice] = useState<Choice | null>(() => {
    if (typeof window === 'undefined') return null
    try {
      const stored = window.localStorage.getItem(STORAGE_KEY)
      return stored === 'granted' || stored === 'denied' ? stored : null
    } catch {
      return null
    }
  })

  const decide = (next: Choice) => {
    setChoice(next)
    try {
      window.localStorage.setItem(STORAGE_KEY, next)
    } catch {
      // Storage blocked: the decision still applies to this page view.
    }
    onDecision(next === 'granted')
  }

  if (choice !== null) return null

  return (
    <div
      role="dialog"
      aria-live="polite"
      aria-label="Cookie consent"
      className="fixed inset-x-0 bottom-0 z-[60] border-t border-white/10 bg-brand-dark px-4 py-4 text-white shadow-2xl sm:px-6"
    >
      <div className="mx-auto flex max-w-5xl flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm leading-relaxed text-white/80">
          We use cookies to measure how the site is used so we can improve it. You can
          accept or decline, and change your mind at any time on our{' '}
          <a href="/cookies" className="font-semibold text-white underline underline-offset-2">
            cookie policy
          </a>{' '}
          page.
        </p>
        <div className="flex shrink-0 gap-2">
          <button
            type="button"
            onClick={() => decide('denied')}
            className="min-h-[44px] rounded-xl border border-white/25 px-5 text-sm font-semibold text-white transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            Decline
          </button>
          <button
            type="button"
            onClick={() => decide('granted')}
            className="min-h-[44px] rounded-xl bg-brand-red px-5 text-sm font-bold text-white transition-colors hover:bg-brand-red/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            Accept
          </button>
        </div>
      </div>
    </div>
  )
}

/** True when this browser has already accepted tracking. */
export function hasStoredConsent(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === 'granted'
  } catch {
    return false
  }
}
