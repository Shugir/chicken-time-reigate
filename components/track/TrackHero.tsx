'use client'

import { Bike, CalendarClock, Clock, Store } from 'lucide-react'
import { statusTone, isLiveStatus, elapsedLabel } from '@/lib/account/order-progress'
import { orderJourney } from '@/lib/track/journey'
import { londonTime, londonDateTime } from '@/lib/track/london-time'

const TONE_CLASS = {
  danger: 'bg-red-500/15 text-red-600 dark:text-red-400 border-red-500/25',
  success: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/25',
  live: 'bg-brand-red/10 text-brand-red border-brand-red/30',
} as const

/** Last six characters of the UUID, upper case: what the customer can read out. */
export function shortRef(id: string): string {
  return id.slice(-6).toUpperCase()
}

export interface TrackHeroProps {
  id: string
  status: string
  delivery_status: string | null
  order_type: string | null
  customer_name: string | null
  created_at: string
  scheduled_for: string | null
  now: Date
  /** Why the kitchen declined, so the badge can say Declined rather than Cancelled. */
  rejection_reason?: string | null
}

/**
 * Order reference, who it is for, and where the order stands right now. The
 * live badge pulses only while the order is still moving.
 */
export function TrackHero({
  id,
  status,
  delivery_status,
  order_type,
  customer_name,
  created_at,
  scheduled_for,
  now,
  rejection_reason,
}: TrackHeroProps) {
  const live = isLiveStatus({ status, delivery_status })
  const tone = statusTone({ status, delivery_status })
  // One source with the status card and /account, including the decline, so the badge
  // here can never say "Cancelled" while the card below says "Declined by the kitchen".
  const label = orderJourney({ status, delivery_status, order_type, rejection_reason }).badge
  const pickup = order_type === 'pickup'
  const TypeIcon = pickup ? Store : Bike

  const scheduledIsFuture = Boolean(
    scheduled_for && new Date(scheduled_for).getTime() > now.getTime() + 60_000,
  )

  return (
    <header className="relative overflow-hidden rounded-3xl border border-zinc-200 bg-zinc-50 px-5 py-5 dark:border-white/10 dark:bg-[#171515] sm:px-7 sm:py-6">
      {/* One crimson wash behind the reference: the only colour in the hero. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-24 -top-28 h-56 w-56 rounded-full bg-brand-red/10 blur-3xl"
      />

      <div className="relative flex flex-wrap items-start justify-between gap-x-8 gap-y-4">
        <div className="min-w-0">
          <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
            {customer_name ? `For ${customer_name}` : 'Your order'}
          </p>
          <h1 className="mt-0.5 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-2xl font-bold tracking-tight text-brand-dark dark:text-white sm:text-3xl">
            Order
            <span className="tabular-nums">#{shortRef(id)}</span>
          </h1>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${TONE_CLASS[tone]}`}
            >
              {live && (
                <span aria-hidden="true" className="relative flex h-1.5 w-1.5">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-brand-red opacity-75 motion-reduce:animate-none" />
                  <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-brand-red" />
                </span>
              )}
              {label}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 px-2.5 py-1 text-xs font-medium text-zinc-600 dark:border-white/10 dark:text-zinc-300">
              <TypeIcon size={12} aria-hidden="true" />
              {pickup ? 'Collection' : 'Delivery'}
            </span>
          </div>
        </div>

        <dl className="flex shrink-0 flex-wrap gap-x-6 gap-y-2 text-xs">
          <div>
            <dt className="text-zinc-500 dark:text-zinc-500">Placed</dt>
            <dd className="mt-0.5 font-medium tabular-nums text-brand-dark dark:text-zinc-200">
              {londonTime(created_at)}
            </dd>
          </div>
          <div>
            <dt className="text-zinc-500 dark:text-zinc-500">Elapsed</dt>
            <dd className="mt-0.5 font-medium tabular-nums text-brand-dark dark:text-zinc-200">
              {elapsedLabel(created_at, now)}
            </dd>
          </div>
          {scheduledIsFuture && scheduled_for && (
            <div>
              <dt className="text-zinc-500 dark:text-zinc-500">Scheduled</dt>
              <dd className="mt-0.5 inline-flex items-center gap-1 font-medium tabular-nums text-amber-700 dark:text-brand-yellow">
                <CalendarClock size={12} aria-hidden="true" />
                {londonTime(scheduled_for)}
              </dd>
            </div>
          )}
        </dl>
      </div>

      {scheduledIsFuture && scheduled_for && (
        <p className="relative mt-4 flex items-start gap-2 rounded-xl border border-brand-yellow/25 bg-brand-yellow/[0.07] px-3 py-2.5 text-xs text-amber-800 dark:text-brand-yellow">
          <Clock size={13} aria-hidden="true" className="mt-px shrink-0" />
          <span>
            Scheduled for {londonDateTime(scheduled_for)}. We will start preparing your order closer to that time.
          </span>
        </p>
      )}
    </header>
  )
}
