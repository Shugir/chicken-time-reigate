'use client'

import { useEffect, useRef } from 'react'
import { usePathname } from 'next/navigation'

/** Someone who declined the cookie banner, or whose browser asks not to be tracked, is not counted. */
function optedOut(): boolean {
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean }
  if (nav.globalPrivacyControl || nav.doNotTrack === '1') return true
  try {
    return window.localStorage.getItem('ct-consent-v1') === 'denied'
  } catch {
    return true // Storage is blocked, so their choice cannot be read.
  }
}

/** Counts each public page once (POST /api/visit). It stores nothing on the device. */
export function VisitBeacon() {
  const pathname = usePathname()
  const last = useRef<string | null>(null)

  useEffect(() => {
    if (!pathname || last.current === pathname) return
    last.current = pathname
    if (!optedOut()) navigator.sendBeacon?.('/api/visit', JSON.stringify({ path: pathname }))
  }, [pathname])

  return null
}
