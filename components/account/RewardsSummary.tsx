'use client'

import Link from 'next/link'
import { ArrowUpRight, Gift, Lock, Sparkles } from 'lucide-react'
import { customerRatesCopy } from '@/lib/loyalty/rates'
import type { Wallet } from './types'
import { Skeleton } from './ui'

const STATUS_LABEL: Record<string, string> = {
  eligible: 'Ready to redeem',
  unaffordable: 'Keep earning',
  tier_locked: 'Tier locked',
  redeemed: 'Redeemed',
}

/**
 * Summary of the loyalty wallet. Redemption itself stays on /account/rewards:
 * one place owns that flow, so nothing is implemented twice.
 */
export function RewardsSummary({ wallet, loading }: { wallet: Wallet | null; loading: boolean }) {
  if (loading && !wallet) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-24 w-full" />
      </div>
    )
  }

  if (!wallet) {
    return (
      <div className="rounded-2xl border border-zinc-200 p-6 dark:border-white/10">
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          We could not load your rewards. Open the full wallet to try again.
        </p>
        <Link href="/account/rewards" className="mt-3 inline-flex text-sm font-semibold text-brand-red dark:text-red-400">
          Open full wallet
        </Link>
      </div>
    )
  }

  const ready = wallet.rewards.filter((r) => r.status === 'eligible').slice(0, 3)
  const progress = wallet.tier_progress_pct

  return (
    <div className="space-y-4">
      <section
        aria-label="Loyalty tier"
        className="relative overflow-hidden rounded-2xl border border-brand-yellow/25 bg-gradient-to-br from-amber-50 to-white p-5 dark:from-[#231c12] dark:to-[#171515]"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Your tier</p>
            <p className="mt-0.5 inline-flex items-center gap-2 text-lg font-bold text-brand-dark dark:text-white">
              <Sparkles size={16} aria-hidden="true" className="text-brand-yellow" />
              {wallet.tier?.name ?? 'Member'}
            </p>
          </div>
          <div className="text-right">
            <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Balance</p>
            <p className="text-lg font-bold tabular-nums text-brand-dark dark:text-white">
              {wallet.balance.toLocaleString('en-GB')} pts
            </p>
          </div>
        </div>

        <div
          role="progressbar"
          aria-label="Progress to the next tier"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress}
          aria-valuetext={
            wallet.points_to_next_tier === null
              ? 'Top tier reached'
              : `${wallet.points_to_next_tier.toLocaleString('en-GB')} points to ${wallet.next_tier?.name ?? 'the next tier'}`
          }
          className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-white/10"
        >
          <div className="h-full rounded-full bg-brand-yellow transition-[width] duration-500 ease-out motion-reduce:transition-none" style={{ width: `${progress}%` }} />
        </div>
        <p className="mt-2 text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
          {wallet.points_to_next_tier === null
            ? 'You are on the top tier.'
            : wallet.points_to_next_tier === 0
              ? `Ready for ${wallet.next_tier?.name ?? 'the next tier'}.`
              : `${wallet.points_to_next_tier.toLocaleString('en-GB')} more to ${wallet.next_tier?.name ?? 'next tier'}`}
        </p>
        <p className="mt-1 text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
          {customerRatesCopy(wallet.rates, wallet.tier?.multiplier)}
        </p>
      </section>

      <section aria-label="Rewards you can redeem now">
        <h3 className="mb-2 text-sm font-semibold text-brand-dark dark:text-white">
          {ready.length > 0 ? 'Ready to redeem' : 'Building up'}
        </h3>
        {ready.length === 0 ? (
          <p className="rounded-2xl border border-zinc-200 px-4 py-5 text-sm text-zinc-500 dark:border-white/10 dark:text-zinc-400">
            No reward is unlocked at your balance yet. Keep ordering to earn points.
          </p>
        ) : (
          <ul className="space-y-2">
            {ready.map((reward) => (
              <li
                key={reward.id}
                className="flex items-center gap-3 rounded-xl border border-zinc-200 px-3.5 py-3 dark:border-white/10"
              >
                <Gift size={15} aria-hidden="true" className="shrink-0 text-brand-red dark:text-red-400" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-brand-dark dark:text-white">{reward.title}</p>
                  <p className="text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
                    {reward.points_cost.toLocaleString('en-GB')} pts
                    {reward.expiring_soon && reward.days_until_expiry !== null && (
                      <span className="ml-2 text-amber-700 dark:text-brand-yellow">Expires soon</span>
                    )}
                  </p>
                </div>
                <span className="shrink-0 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                  {STATUS_LABEL[reward.status]}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {wallet.rewards.some((r) => r.status === 'tier_locked') && (
        <p className="flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
          <Lock size={12} aria-hidden="true" />
          Some rewards unlock at a higher tier.
        </p>
      )}

      <Link
        href="/account/rewards"
        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-zinc-200 px-4 text-sm font-semibold text-brand-dark transition-colors hover:bg-zinc-50 dark:border-white/10 dark:text-white dark:hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red"
      >
        Open full wallet
        <ArrowUpRight size={14} aria-hidden="true" />
      </Link>
    </div>
  )
}
