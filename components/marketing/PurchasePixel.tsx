'use client'

import { useEffect } from 'react'
import { firePurchaseOnce, isPaidReturn, retryUntil, type UrlSnapshot } from '@/lib/marketing/pixel-events'

// Captured when the document loads: the track page strips ?session_id once it
// has confirmed the payment, which can happen before the order arrives.
const landing: UrlSnapshot | null =
  typeof window === 'undefined' ? null : { path: window.location.pathname, search: window.location.search }

/**
 * Fires Purchase once for a Stripe return (`?session_id=`) with a real total.
 * Renders nothing and never throws into the track page.
 */
export function PurchasePixel({ order }: { order: { id: string; total_amount: number } | null }) {
  const id = order?.id
  const total = Number(order?.total_amount)

  useEffect(() => {
    try {
      if (!id || !(total > 0)) return
      if (!isPaidReturn(landing, { path: window.location.pathname, search: window.location.search })) return
      // On a Stripe return the tracker scripts may still be loading: retry briefly.
      // Nothing is marked as sent until a tracker has actually received it.
      return retryUntil(() => firePurchaseOnce(id, total, id))
    } catch {
      // Tracking must never affect the confirmation page.
    }
  }, [id, total])

  return null
}
