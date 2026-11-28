'use client'

import { useCallback, useState } from 'react'
import { CookieConsent } from './CookieConsent'
import { Analytics } from './Analytics'
import type { TrackingConfig } from '@/lib/seo/analytics'

const STORAGE_KEY = 'ct-consent-v1'

/**
 * Wires the consent banner to the script loader.
 *
 * The stored choice is read in a state initialiser, which runs on the client
 * during the first render, so a returning visitor gets tracking immediately
 * without a second pass. A first-time visitor starts at `false` and nothing
 * loads until they press Accept.
 */
export function ConsentGate({
  config,
  enabled,
}: {
  config: TrackingConfig
  enabled: boolean
}) {
  const [agreed, setAgreed] = useState(() => {
    if (typeof window === 'undefined') return false
    try {
      return window.localStorage.getItem(STORAGE_KEY) === 'granted'
    } catch {
      return false
    }
  })

  const onDecision = useCallback((granted: boolean) => setAgreed(granted), [])

  if (!enabled) return null

  return (
    <>
      <Analytics config={config} enabled={agreed} />
      <CookieConsent onDecision={onDecision} />
    </>
  )
}
