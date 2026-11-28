'use client'

import { useState } from 'react'
import { ArrowRight, Check, Copy, Tag } from 'lucide-react'
import type { PromoCode } from './types'
import { EmptyState, Skeleton } from './ui'

function discountLabel(promo: PromoCode): string {
  return promo.discount_type === 'percentage'
    ? `${Number(promo.discount_value)}% off`
    : `£${Number(promo.discount_value).toFixed(2)} off`
}

/**
 * One voucher. "Use at checkout" copies the code and hands it to /checkout
 * through sessionStorage, so the customer never retypes it.
 */
export function OfferCard({
  promo,
  onUse,
}: {
  promo: PromoCode
  onUse: (code: string) => void
}) {
  const [copied, setCopied] = useState(false)

  function copyCode() {
    navigator.clipboard.writeText(promo.code).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    })
  }

  return (
    <li className="flex flex-col gap-4 rounded-2xl border border-dashed border-zinc-300 bg-white p-4 sm:flex-row sm:items-center dark:border-white/15 dark:bg-zinc-900/60">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-sm font-bold tracking-[0.15em] text-brand-dark dark:text-white">
            {promo.code}
          </span>
          <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
            {discountLabel(promo)}
          </span>
        </div>
        <p className="mt-1 text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
          {Number(promo.min_order_amount) > 0
            ? `Minimum order £${Number(promo.min_order_amount).toFixed(2)}`
            : 'No minimum order'}
        </p>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          onClick={copyCode}
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-zinc-200 px-3 text-xs font-medium text-zinc-600 transition-colors hover:bg-zinc-50 dark:border-white/10 dark:text-zinc-300 dark:hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red"
        >
          {copied ? <Check size={12} className="text-emerald-600 dark:text-emerald-400" aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
        <button
          type="button"
          onClick={() => onUse(promo.code)}
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-brand-red px-3 text-xs font-semibold text-white transition-colors hover:bg-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red focus-visible:ring-offset-2 dark:focus-visible:ring-offset-zinc-900"
        >
          Use at checkout
          <ArrowRight size={12} aria-hidden="true" />
        </button>
      </div>
    </li>
  )
}

export function OffersList({
  offers,
  loaded,
  onUse,
}: {
  offers: PromoCode[]
  loaded: boolean
  onUse: (code: string) => void
}) {
  if (!loaded) {
    return (
      <div className="space-y-2.5">
        {[0, 1].map((i) => (
          <Skeleton key={i} className="h-20 w-full" />
        ))}
      </div>
    )
  }

  if (offers.length === 0) {
    return (
      <EmptyState
        icon={<Tag size={20} />}
        title="No offers running right now"
        body="New vouchers appear here as soon as the shop publishes them. Your loyalty rewards are always available on the Rewards tab."
      />
    )
  }

  return (
    <ul className="space-y-2.5">
      {offers.map((promo) => (
        <OfferCard key={promo.code} promo={promo} onUse={onUse} />
      ))}
    </ul>
  )
}
