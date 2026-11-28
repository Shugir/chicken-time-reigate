'use client'

import Link from 'next/link'
import { LifeBuoy, MapPin, Store } from 'lucide-react'

const surface =
  'rounded-2xl border border-zinc-200 bg-white dark:border-white/10 dark:bg-zinc-900/60'

export interface DestinationCardProps {
  pickup: boolean
  deliveryAddress: string | null
}

/**
 * Where the food is going, or where to collect it. Only ever shows what the
 * order actually holds: no invented ETA, no address for a collection order.
 */
export function DestinationCard({ pickup, deliveryAddress }: DestinationCardProps) {
  return (
    <section className={`${surface} p-5 sm:p-6`} aria-labelledby="destination-heading">
      <h2 id="destination-heading" className="text-base font-semibold tracking-tight text-brand-dark dark:text-white">
        {pickup ? 'Collection' : 'Delivering to'}
      </h2>

      <div className="mt-3 flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-zinc-100 text-zinc-500 dark:bg-white/[0.06] dark:text-zinc-400">
          {pickup ? <Store size={16} aria-hidden="true" /> : <MapPin size={16} aria-hidden="true" />}
        </span>
        <div className="min-w-0 text-sm">
          {pickup ? (
            <>
              <p className="font-medium text-brand-dark dark:text-zinc-200">Collect from the shop</p>
              <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                We will mark this order ready as soon as your food is packed.
              </p>
            </>
          ) : deliveryAddress ? (
            <p className="whitespace-pre-line font-medium leading-relaxed text-brand-dark dark:text-zinc-200">
              {deliveryAddress}
            </p>
          ) : (
            <p className="text-zinc-500 dark:text-zinc-400">
              No address was saved with this order. Call us and we will confirm where to bring it.
            </p>
          )}
        </div>
      </div>

      <div className="mt-4 border-t border-zinc-100 pt-3 dark:border-white/[0.07]">
        <Link
          href="/contact"
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg text-xs font-medium text-zinc-500 transition-colors hover:text-brand-red dark:text-zinc-400 dark:hover:text-brand-red focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red rounded"
        >
          <LifeBuoy size={13} aria-hidden="true" />
          Need help with your order?
        </Link>
      </div>
    </section>
  )
}
