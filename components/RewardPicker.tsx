'use client'

import { useEffect, useState } from 'react'
import { AlertCircle, Clock, Gift, Star } from 'lucide-react'
import { selectableRewards, type CheckoutReward } from '@/lib/reward-checkout'

interface RewardPickerProps {
  subtotal:         number
  /** A deals-engine discount already applies — the checkout API refuses a reward on top. */
  dealsBlocked:     boolean
  selectedRewardId: string | null
  onSelect:         (reward: CheckoutReward | null) => void
}

function expiryLabel(days: number): string {
  if (days <= 0) return 'Expires today'
  if (days === 1) return 'Expires tomorrow'
  return `Expires in ${days} days`
}

export default function RewardPicker({ subtotal, dealsBlocked, selectedRewardId, onSelect }: RewardPickerProps) {
  const [rewards, setRewards]             = useState<CheckoutReward[] | null>(null)
  const [authenticated, setAuthenticated] = useState(false)

  useEffect(() => {
    fetch('/api/rewards')
      .then((r) => r.json())
      .then((d) => {
        setAuthenticated(Boolean(d.authenticated))
        setRewards(d.rewards ?? [])
      })
      .catch(() => setRewards([]))
  }, [])

  const available = rewards ? selectableRewards(rewards, subtotal) : []

  // Guests and carts with nothing to spend points on get no card at all, matching
  // how the retired points slider stayed out of the way when it had no offer.
  if (!authenticated || available.length === 0) return null

  return (
    <div className="space-y-3">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-brand-dark dark:text-white">
        <Gift size={14} aria-hidden="true" className="text-brand-red" />
        Use a reward
      </h3>

      {dealsBlocked ? (
        <div className="flex items-start gap-2 rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-800 dark:text-brand-yellow">
          <AlertCircle size={14} aria-hidden="true" className="mt-0.5 shrink-0" />
          A bundle deal already applies to this order. Rewards can&apos;t be combined with deals — change your items to use one.
        </div>
      ) : (
        <>
          <div className="space-y-2">
            {available.map((reward) => {
              const selected = reward.id === selectedRewardId
              return (
                <button
                  key={reward.id}
                  type="button"
                  onClick={() => onSelect(selected ? null : reward)}
                  className={`w-full rounded-xl border px-3.5 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red ${
                    selected
                      ? 'border-brand-red bg-brand-red/10'
                      : 'border-zinc-200 hover:border-zinc-300 dark:border-white/10 dark:hover:border-white/20'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium leading-tight text-brand-dark dark:text-white">{reward.title}</p>
                      {reward.benefit !== reward.title && (
                        <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">{reward.benefit}</p>
                      )}
                      {reward.expiring_soon && reward.days_until_expiry !== null && (
                        <p className="mt-1 flex items-center gap-1 text-[10px] font-medium text-red-600 dark:text-red-400">
                          <Clock size={10} aria-hidden="true" />
                          {expiryLabel(reward.days_until_expiry)}
                        </p>
                      )}
                    </div>
                    <span className="flex shrink-0 items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold tabular-nums text-amber-700 dark:text-brand-yellow">
                      <Star size={10} aria-hidden="true" />
                      {reward.points_cost.toLocaleString('en-GB')} pts
                    </span>
                  </div>
                  {selected && (
                    <p className="mt-2 text-xs font-semibold text-brand-red dark:text-red-400">
                      Applied — tap again to remove
                    </p>
                  )}
                </button>
              )
            })}
          </div>

          {selectedRewardId && (
            <p className="text-xs text-gray-500">
              Your points are spent when you continue to payment. A reward can&apos;t be combined with a promo code.
            </p>
          )}
        </>
      )}
    </div>
  )
}
