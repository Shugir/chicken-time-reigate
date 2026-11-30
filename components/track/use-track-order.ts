'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '@/lib/supabase-browser'
import { isLiveStatus } from '@/lib/account/order-progress'
import type { RawOrderItem } from '@/lib/track/group-order-items'

export interface TrackedOrder {
  id: string
  status: string
  delivery_status: string | null
  order_type: string | null
  total_amount: number
  scheduled_for: string | null
  created_at: string
  updated_at?: string | null
  /** When the kitchen accepted; absent on an order still awaiting or declined. */
  accepted_at?: string | null
  /** Why the kitchen declined. Shop-written and PII-free; null unless declined. */
  rejection_reason?: string | null
  customer_name: string | null
  delivery_address: string | null
  driver_id: string | null
  driver_name: string | null
  order_items: RawOrderItem[]
  /** The deals the order earned, so the receipt can name each box and its saving. */
  applied_deals?: { deal_id: string; name: string; type: string; savings: number }[] | null
}

/** How often the page refetches while the order is still moving. */
const POLL_MS = 15_000

interface UseTrackOrder {
  order: TrackedOrder | null
  notFound: boolean
  /** True only on the first load; later refreshes keep the last order on screen. */
  loading: boolean
  refreshing: boolean
  /** When the last successful fetch landed, or null before the first one. */
  updatedAt: Date | null
  refresh: () => Promise<void>
}

/**
 * Fetches one order and keeps it current: a Supabase realtime UPDATE for signed-in
 * customers, and a 15s poll as the backstop. Guest orders never match the realtime
 * RLS policy, so the poll is what makes guest tracking live at all.
 */
export function useTrackOrder(orderId: string): UseTrackOrder {
  const [order, setOrder] = useState<TrackedOrder | null>(null)
  const [notFound, setNotFound] = useState(false)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null)

  // The realtime handler compares this to detect a newly assigned driver.
  const driverIdRef = useRef<string | null>(null)
  // Read by the poll so its interval can stop once the order arrives, without
  // listing `order` as a dependency (which would resubscribe the channel).
  const liveRef = useRef(true)

  const refresh = useCallback(async () => {
    if (!orderId) return
    setRefreshing(true)
    try {
      const res = await fetch(`/api/track?id=${encodeURIComponent(orderId)}`, { cache: 'no-store' })
      if (!res.ok) {
        setNotFound(true)
        return
      }
      const data = (await res.json()) as TrackedOrder
      setOrder(data)
      setNotFound(false)
      setUpdatedAt(new Date())
      driverIdRef.current = data.driver_id ?? null
      liveRef.current = isLiveStatus(data)
    } catch {
      setNotFound(true)
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [orderId])

  // First paint: the fetch lands in a promise callback, so no state is written
  // synchronously from this effect.
  useEffect(() => {
    Promise.resolve().then(() => refresh())
  }, [refresh])

  useEffect(() => {
    if (!orderId) return

    const channel = supabase
      .channel(`order-track-${orderId}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'orders', filter: `id=eq.${orderId}` },
        (payload) => {
          const updated = payload.new as {
            status?: string
            driver_id?: string | null
            delivery_status?: string | null
            rejection_reason?: string | null
            accepted_at?: string | null
          }
          if (updated.status) {
            // Carry the whole acceptance transition, not just the status word: a reject
            // must show its reason and stop the poll without waiting for the next fetch.
            setOrder((prev) => (prev ? {
              ...prev,
              status: updated.status!,
              delivery_status: updated.delivery_status !== undefined ? updated.delivery_status : prev.delivery_status,
              rejection_reason: updated.rejection_reason !== undefined ? updated.rejection_reason : prev.rejection_reason,
              accepted_at: updated.accepted_at !== undefined ? updated.accepted_at : prev.accepted_at,
            } : prev))
            liveRef.current = isLiveStatus({
              status: updated.status,
              delivery_status: updated.delivery_status ?? null,
            })
          }
          // A driver being assigned changes what the status card says, so refetch.
          if (updated.driver_id !== driverIdRef.current) {
            driverIdRef.current = updated.driver_id ?? null
            void refresh()
          }
        },
      )
      .subscribe()

    const poll = setInterval(() => {
      // Stop once the order has arrived; nothing more will change.
      if (!liveRef.current) return
      void refresh()
    }, POLL_MS)

    return () => {
      supabase.removeChannel(channel)
      clearInterval(poll)
    }
  }, [orderId, refresh])

  return { order, notFound, loading, refreshing, updatedAt, refresh }
}
