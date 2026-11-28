'use client'

import { Check, Loader2, Tag } from 'lucide-react'
import RewardPicker from '@/components/RewardPicker'
import type { CheckoutReward } from '@/lib/reward-checkout'

export function PromoCard({
  promoCode,
  onPromoCodeChange,
  onApply,
  promoLoading,
  promoError,
  promoApplied,
  activeReward,
  dealsBlocked,
  onSelectReward,
  displaySubtotal,
}: {
  promoCode: string
  onPromoCodeChange: (value: string) => void
  onApply: () => void
  promoLoading: boolean
  promoError: string | null
  promoApplied: { code: string; discount_amount: number } | null
  activeReward: CheckoutReward | null
  dealsBlocked: boolean
  onSelectReward: (reward: CheckoutReward | null) => void
  displaySubtotal: number
}) {
  return (
    <section
      aria-labelledby="promo-heading"
      className="rounded-2xl border border-zinc-200 bg-white p-4 dark:border-white/10 dark:bg-[#171515]"
    >
      <h2 id="promo-heading" className="flex items-center gap-1.5 text-sm font-semibold text-brand-dark dark:text-white">
        <Tag size={13} aria-hidden="true" />
        Promo code
      </h2>

      {promoApplied ? (
        <p className="mt-2.5 flex items-center justify-between gap-2 rounded-xl bg-emerald-500/10 px-3 py-2.5 text-sm text-emerald-700 dark:text-emerald-400">
          <span className="inline-flex items-center gap-1.5 font-semibold">
            <Check size={13} aria-hidden="true" />
            {promoApplied.code} applied
          </span>
          <span className="font-bold tabular-nums">−£{promoApplied.discount_amount.toFixed(2)}</span>
        </p>
      ) : (
        <>
          <div className="mt-2.5 flex gap-2">
            <label htmlFor="promo-code" className="sr-only">
              Promo code
            </label>
            <input
              id="promo-code"
              type="text"
              value={promoCode}
              onChange={(e) => onPromoCodeChange(e.target.value.toUpperCase())}
              onKeyDown={(e) => { if (e.key === 'Enter') onApply() }}
              disabled={Boolean(activeReward)}
              placeholder="Enter a code"
              aria-describedby={promoError ? 'promo-error' : undefined}
              className="min-h-[44px] flex-1 rounded-xl border border-zinc-300 bg-zinc-50 px-3.5 text-sm uppercase text-brand-dark placeholder:normal-case placeholder:text-zinc-500 focus:border-brand-red focus:outline-none focus:ring-2 focus:ring-brand-red disabled:opacity-50 dark:border-white/10 dark:bg-black/30 dark:text-white"
            />
            <button
              type="button"
              onClick={onApply}
              disabled={!promoCode.trim() || promoLoading || Boolean(activeReward)}
              className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-zinc-300 px-4 text-sm font-semibold text-brand-dark transition-colors hover:bg-zinc-50 disabled:opacity-50 dark:border-white/15 dark:text-white dark:hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red"
            >
              {promoLoading ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : 'Apply'}
            </button>
          </div>
          {promoError && (
            <p id="promo-error" role="alert" className="mt-2 text-xs text-red-600 dark:text-red-400">
              {promoError}
            </p>
          )}
          {activeReward && (
            <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">
              Remove your reward to use a promo code instead.
            </p>
          )}
        </>
      )}

      {/* The picker renders nothing for guests and for carts with no available
          reward. The divider is only drawn when an applied reward proves one
          exists, so it can never float above an empty space. */}
      {activeReward ? (
        <div className="mt-3 border-t border-zinc-200 pt-3 dark:border-white/10">
          <RewardPicker
            subtotal={displaySubtotal}
            dealsBlocked={dealsBlocked}
            selectedRewardId={activeReward.id}
            onSelect={onSelectReward}
          />
        </div>
      ) : (
        <RewardPicker
          subtotal={displaySubtotal}
          dealsBlocked={dealsBlocked}
          selectedRewardId={null}
          onSelect={onSelectReward}
        />
      )}
    </section>
  )
}
