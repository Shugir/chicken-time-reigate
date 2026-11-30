'use client'

import Link from 'next/link'
import { useMemo } from 'react'
import { Bike, Receipt, RefreshCw, Store } from 'lucide-react'
import { statusTone, elapsedLabel, isLiveStatus } from '@/lib/account/order-progress'
import { orderJourney } from '@/lib/track/journey'
import { groupAccountLines } from '@/lib/account/group-lines'
import { formatDateTime } from '@/lib/utils/format-date'
import type { Order } from './types'
import { OrderProgress } from './OrderProgress'

const TONE_CLASS: Record<ReturnType<typeof statusTone>, string> = {
  danger: 'bg-red-500/15 text-red-600 dark:text-red-400',
  success: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
  live: 'bg-amber-500/15 text-amber-700 dark:text-brand-yellow',
}

function shortId(id: string): string {
  return id.slice(-6).toUpperCase()
}

/** Card for one live order: status, progress, items, and the three actions. */
export function ActiveOrderCard({
  order,
  now,
  onReorder,
  reorderBusy,
}: {
  order: Order
  now: Date
  onReorder: (order: Order) => void
  reorderBusy: boolean
}) {
  const tone = statusTone(order)
  const live = isLiveStatus(order)
  const pickup = order.order_type === 'pickup'
  const TypeIcon = pickup ? Store : Bike
  // The same model /track reads, so the pill here says exactly what the order page says:
  // "Waiting", "In the kitchen", "Declined".
  const journey = orderJourney({
    status: order.status,
    delivery_status: order.delivery_status,
    order_type: order.order_type,
    accepted_at: order.accepted_at ?? null,
    rejection_reason: order.rejection_reason ?? null,
  })
  const declined = journey.kind === 'declined'

  const { lines, dealPricingApplied } = useMemo(
    () => groupAccountLines(order.order_items, Number(order.total_amount)),
    [order.order_items, order.total_amount],
  )

  return (
    <article className="rounded-2xl border border-zinc-200 bg-white p-5 dark:border-white/10 dark:bg-zinc-900/60">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold tabular-nums text-brand-dark dark:text-white">
              #{shortId(order.id)}
            </h3>
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${TONE_CLASS[tone]}`}>
              {journey.badge}
            </span>
            {live && (
              <span aria-hidden="true" className="relative flex h-1.5 w-1.5">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-brand-red opacity-75 motion-reduce:animate-none" />
                <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-brand-red" />
              </span>
            )}
          </div>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-zinc-500 dark:text-zinc-400">
            <span className="inline-flex items-center gap-1">
              <TypeIcon size={12} aria-hidden="true" />
              {pickup ? 'Collection' : 'Delivery'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{elapsedLabel(order.created_at, now)}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{formatDateTime(order.created_at)}</span>
          </p>
        </div>
        <p className="shrink-0 text-base font-bold tabular-nums text-brand-dark dark:text-white">
          £{Number(order.total_amount).toFixed(2)}
        </p>
      </header>

      <div className="mt-5">
        <OrderProgress order={order} />
      </div>

      {declined && (
        <div className="mt-4 rounded-xl border border-red-500/25 bg-red-500/10 px-3.5 py-3">
          <p className="text-[11px] font-bold uppercase tracking-widest text-red-700 dark:text-red-400">
            {journey.reason ? 'Reason' : 'Reason not given'}
          </p>
          <p className={`mt-1 text-sm ${journey.reason ? 'font-medium text-red-800 dark:text-red-200' : 'text-red-700/80 dark:text-red-300/80'}`}>
            {journey.reason ?? journey.reasonFallback}
          </p>
          {journey.paymentNote && (
            <p className="mt-2 text-xs text-zinc-600 dark:text-zinc-400">{journey.paymentNote}</p>
          )}
        </div>
      )}

      <ul className="mt-5 space-y-2 border-t border-zinc-100 pt-4 dark:border-white/[0.07]">
        {lines.map((line) => (
          <li key={line.key} className="flex items-start justify-between gap-3 text-sm">
            <div className="min-w-0">
              <p className="text-brand-dark dark:text-zinc-200">
                <span className="tabular-nums">{line.quantity}×</span> {line.name}
              </p>
              {line.note && (
                <p className="mt-0.5 text-[11px] text-emerald-600 dark:text-emerald-400">{line.note}</p>
              )}
              {line.modifiers.length > 0 && (
                <ul className="mt-1 flex flex-wrap gap-1">
                  {line.modifiers.map((mod) => (
                    <li
                      key={mod}
                      className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium text-zinc-600 dark:bg-white/[0.06] dark:text-zinc-400"
                    >
                      {mod}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {/* A deal makes the lot cheaper than the lines add up to, so per-line
                prices would read as an overcharge. Hidden, like the /track receipt. */}
            {!dealPricingApplied && (
              <span className="shrink-0 tabular-nums text-zinc-500 dark:text-zinc-400">
                £{line.total.toFixed(2)}
              </span>
            )}
          </li>
        ))}
      </ul>

      {dealPricingApplied && (
        <p className="mt-3 rounded-lg bg-amber-500/10 px-3 py-2 text-[11px] text-amber-700 dark:text-brand-yellow">
          Deal pricing applied — your order total is already discounted.
        </p>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-zinc-100 pt-4 dark:border-white/[0.07]">
        <Link
          href={`/track/${order.id}`}
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-brand-red px-3 text-xs font-semibold text-white transition-colors hover:bg-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red focus-visible:ring-offset-2 dark:focus-visible:ring-offset-zinc-900"
        >
          Track live
        </Link>
        <Link
          href={`/track/${order.id}`}
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 text-xs font-medium text-zinc-600 transition-colors hover:bg-zinc-100 hover:text-brand-dark dark:text-zinc-400 dark:hover:bg-white/[0.06] dark:hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red"
        >
          <Receipt size={13} aria-hidden="true" />
          Receipt
        </Link>
        <button
          type="button"
          onClick={() => onReorder(order)}
          disabled={reorderBusy}
          className="ml-auto inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 text-xs font-medium text-zinc-600 transition-colors hover:bg-zinc-100 hover:text-brand-dark disabled:opacity-50 dark:text-zinc-400 dark:hover:bg-white/[0.06] dark:hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red"
        >
          <RefreshCw size={13} className={reorderBusy ? 'animate-spin' : ''} aria-hidden="true" />
          One-click reorder
        </button>
      </div>
    </article>
  )
}
