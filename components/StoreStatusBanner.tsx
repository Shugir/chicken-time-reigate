'use client'

import { useState, useEffect } from 'react'
import { X } from 'lucide-react'
import { ORDERING_PAUSED, effectiveOrderMode } from '@/lib/order-mode'
import { getStoreSettings } from '@/lib/store-settings-client'

interface StoreData {
  paused:          boolean
  isCurrentlyOpen: boolean
  closedUntil:     string | null
  closedReason:    string
}

export function StoreStatusBanner() {
  const [status, setStatus]       = useState<StoreData | null>(null)
  const [dismissed, setDismissed] = useState(false)

  useEffect(() => {
    getStoreSettings()
      .then(d => { if (d) setStatus({ paused: effectiveOrderMode(d) === 'disabled', isCurrentlyOpen: d.isCurrentlyOpen ?? d.is_open ?? true, closedUntil: d.closedUntil ?? null, closedReason: d.closedReason ?? '' }) })
      .catch(() => {})
  }, [])

  // Not dismissible: it is the reason checkout will not work.
  if (status?.paused) {
    return (
      <div role="status" className="relative bg-amber-500 text-amber-950 px-4 py-3 text-center text-sm font-semibold z-40">
        {ORDERING_PAUSED}. You can still browse the menu. Please check back soon to order.
      </div>
    )
  }
  if (!status || status.isCurrentlyOpen || dismissed) return null

  return (
    <div className="relative bg-amber-500 text-amber-950 px-4 py-3 text-center text-sm font-semibold z-40">
      🍗 We&apos;re currently closed.
      {status.closedUntil && <span className="ml-1.5">{status.closedUntil}.</span>}
      <button
        onClick={() => setDismissed(true)}
        aria-label="Dismiss"
        className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded hover:bg-amber-600/20 transition-colors"
      >
        <X size={16} />
      </button>
    </div>
  )
}
