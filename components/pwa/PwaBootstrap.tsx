'use client'

import { useEffect } from 'react'
import { listenForInstallPrompt } from '@/lib/pwa/install-prompt'

/**
 * Mounted once in the root layout: registers the service worker (scope "/") and starts
 * holding Chrome/Edge's install prompt for whichever Install App control shows later.
 * Production only, so dev's hot reload is never served through a worker.
 */
export function PwaBootstrap() {
  useEffect(() => {
    listenForInstallPrompt()
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {
      // Private mode, blocked storage or an old browser: the site works without it.
    })
  }, [])
  return null
}
