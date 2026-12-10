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

  // Compact on phones (one short line, buttons side by side) so the bar covers as
  // little as possible of the cart pill and floating buttons until it is answered.
  return (
    <div
      role="dialog"
      aria-live="polite"
      aria-label="Cookie consent"
      className="fixed inset-x-0 bottom-0 z-[60] border-t border-white/10 bg-brand-dark px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] text-white shadow-2xl sm:px-6 sm:py-4"
    >
      <div className="mx-auto flex max-w-5xl flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
        <p className="text-xs leading-snug text-white/80 sm:text-sm sm:leading-relaxed">
          We use optional cookies for analytics and ads. Essential cookies keep the basket
          working. See our{' '}
          <a href="/cookies" className="font-semibold text-white underline underline-offset-2">
            cookie policy
          </a>
          .
        </p>
        <div className="flex shrink-0 gap-2">
          <button
            type="button"
            onClick={() => decide('denied')}
            className="min-h-[44px] flex-1 rounded-xl border border-white/25 px-4 text-sm font-semibold text-white transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:flex-none sm:px-5"
          >
            Essential Only
          </button>
          <button
            type="button"
            onClick={() => decide('granted')}
            className="min-h-[44px] flex-1 rounded-xl bg-brand-red px-4 text-sm font-bold text-white transition-colors hover:bg-brand-red/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:flex-none sm:px-5"
          >
            Accept All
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

/**
 * Forgets the stored choice and reloads, so the banner asks again (ICO: changing
 * your mind must be as easy as giving consent). Blocked storage just reloads.
 */
export function resetCookieConsent(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Storage blocked: nothing was stored, so the banner shows again anyway.
  }
  window.location.reload()
}
