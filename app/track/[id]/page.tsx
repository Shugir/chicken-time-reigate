'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { useParams } from 'next/navigation'
import Link from 'next/link'
import { AlertCircle } from 'lucide-react'
import { useTrackOrder } from '@/components/track/use-track-order'
import { TrackHero } from '@/components/track/TrackHero'
import { LiveStatusCard } from '@/components/track/LiveStatusCard'
import { DestinationCard } from '@/components/track/DestinationCard'
import { OrderReceiptCard } from '@/components/track/OrderReceiptCard'
import { TrackActions } from '@/components/track/TrackActions'
import { spendCart } from '@/lib/checkout/placed-order'
import { PurchasePixel } from '@/components/marketing/PurchasePixel'
import { AFTER_PAYMENT_PATH } from '@/lib/post-order-nav'
import { PushToggleButton } from '@/components/pwa/PushToggleButton'
import { orderAcceptsCustomerPush } from '@/lib/pwa/push-subscription'

/** A quiet frame for loading and not-found, in the same dark surface as the rest. */
function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-[70vh] bg-white text-brand-dark dark:bg-[#0f0d0d] dark:text-white">
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">{children}</div>
    </div>
  )
}

function CardSkeleton() {
  return (
    <div className="animate-pulse rounded-2xl border border-zinc-200 bg-white p-5 dark:border-white/10 dark:bg-zinc-900/60 sm:p-6">
      <div className="h-4 w-28 rounded bg-zinc-200 dark:bg-white/[0.06]" />
      <div className="mt-5 space-y-3">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-8 rounded-lg bg-zinc-100 dark:bg-white/[0.04]" />
        ))}
      </div>
    </div>
  )
}

export default function TrackOrderPage() {
  const params = useParams()
  const orderId = typeof params.id === 'string' ? params.id : ''
  const { order, notFound, loading, refreshing, updatedAt, refresh } = useTrackOrder(orderId)

  // Stripe only sends a customer here with ?session_id=… once they have paid, so the cart and
  // any voucher chosen for it are spent. Looking up an older order leaves the basket alone.
  useEffect(() => {
    if (!new URLSearchParams(window.location.search).get('session_id')) return
    try {
      spendCart(window.sessionStorage)
    } catch {
      /* storage unavailable */
    }
  }, [])

  // Stripe sends the customer back with ?session_id=… . That is the one moment the
  // server can confirm the payment itself, which keeps a paid order moving even when
  // no webhook arrives (local dev, or a dropped delivery in production). The
  // transition is idempotent, so a webhook that did arrive changes nothing.
  useEffect(() => {
    if (!orderId || typeof window === 'undefined') return
    const sessionId = new URLSearchParams(window.location.search).get('session_id')
    if (!sessionId) return

    let cancelled = false
    void fetch('/api/checkout/confirm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderId, sessionId }),
    })
      .catch(() => null)
      .finally(() => {
        if (cancelled) return
        // Drop the id so a reload does not resend it; the order is confirmed either way.
        window.history.replaceState(null, '', window.location.pathname)
        void refresh()
      })

    return () => {
      cancelled = true
    }
  }, [orderId, refresh])

  // Elapsed time only moves on a minute boundary; a clock that never ticks is fine
  // for the first render, so this starts at mount rather than during it.
  const [now, setNow] = useState<Date | null>(null)
  useEffect(() => {
    const tick = () => setNow(new Date())
    tick()
    const id = setInterval(tick, 30_000)
    return () => clearInterval(id)
  }, [])

  if (loading) {
    return (
      <Shell>
        <div className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start lg:gap-6">
          <div className="space-y-3.5">
            <div className="h-36 animate-pulse rounded-3xl border border-zinc-200 bg-zinc-50 dark:border-white/10 dark:bg-[#171515]" />
            <CardSkeleton />
          </div>
          <div className="space-y-3.5">
            <CardSkeleton />
          </div>
        </div>
      </Shell>
    )
  }

  if (notFound || !order) {
    return (
      <Shell>
        <div className="mx-auto flex max-w-md flex-col items-center px-2 py-16 text-center">
          <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-red-500/10 text-red-500">
            <AlertCircle size={24} aria-hidden="true" />
          </div>
          <h1 className="text-xl font-bold tracking-tight text-brand-dark dark:text-white">Order not found</h1>
          <p className="mt-1.5 max-w-xs text-sm text-pretty text-zinc-500 dark:text-zinc-400">
            This link may be invalid, or the order no longer exists. If you have your confirmation email, you can look
            it up by order ID.
          </p>
          <Link
            href="/track"
            className="mt-6 inline-flex min-h-[44px] items-center rounded-xl bg-brand-red px-5 text-sm font-semibold text-white transition-colors hover:bg-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red"
          >
            Look up an order
          </Link>
        </div>
      </Shell>
    )
  }

  const pickup = order.order_type === 'pickup'
  const started = new Date(order.created_at)
  const clock = now ?? started

  return (
    <div className="min-h-[70vh] bg-white text-brand-dark dark:bg-[#0f0d0d] dark:text-white">
      <PurchasePixel order={order} />
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
        <div className="mb-4">
          <Link
            href={AFTER_PAYMENT_PATH}
            className="rounded text-xs text-zinc-500 transition-colors hover:text-brand-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red dark:text-zinc-400 dark:hover:text-white"
          >
            ← Back to deals
          </Link>
        </div>

        <div className="space-y-3.5">
          <TrackHero
            id={order.id}
            status={order.status}
            delivery_status={order.delivery_status}
            order_type={order.order_type}
            customer_name={order.customer_name}
            created_at={order.created_at}
            scheduled_for={order.scheduled_for}
            now={clock}
            rejection_reason={order.rejection_reason ?? null}
          />

          <div className="grid gap-3.5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start lg:gap-6">
            {/* Left: where the food is right now, and where it is going */}
            <div className="min-w-0 space-y-3.5">
              <LiveStatusCard
                status={order.status}
                delivery_status={order.delivery_status}
                order_type={order.order_type}
                driver_name={order.driver_name}
                updatedAt={updatedAt}
                refreshing={refreshing}
                onRefresh={() => void refresh()}
                rejectionReason={order.rejection_reason ?? null}
                acceptedAt={order.accepted_at ?? null}
              />
              {orderAcceptsCustomerPush(order.status) && (
                <PushToggleButton role="customer" orderId={order.id} variant="customer" />
              )}
              <DestinationCard pickup={pickup} deliveryAddress={order.delivery_address} />
            </div>

            {/* Right: what was ordered, what was paid, what to do next */}
            <div className="min-w-0 space-y-3.5 lg:sticky lg:top-24">
              <OrderReceiptCard items={order.order_items} totalAmount={order.total_amount} appliedDeals={order.applied_deals} />
              <TrackActions />
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
