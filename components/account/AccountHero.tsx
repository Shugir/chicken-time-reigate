'use client'

import Link from 'next/link'
import { ArrowRight, LogOut, RefreshCw, Sparkles } from 'lucide-react'
import type { Wallet } from './types'
import { Hairline } from './ui'
import { greetingName } from '@/lib/account/page-helpers'

/** "Good evening, Jane" — the greeting follows the local clock, not a stored value. */
function greeting(now: Date): string {
  const h = now.getHours()
  if (h < 12) return 'Good morning'
  if (h < 18) return 'Good afternoon'
  return 'Good evening'
}

/**
 * The first name to greet with, or null. A sign-up email local-part is not a
 * name, so it is only used when it looks like one: no digits or machine
 * separators, and short enough to be a person.
 */
function firstName(profileName: string | null, email: string | null | undefined): string | null {
  return greetingName(profileName, email)
}

/** Last meal that can be rebuilt: newest order with at least one surviving line. */
export interface OrderAgainOffer {
  orderId: string
  itemCount: number
  total: number
  busy: boolean
}

export function AccountHero({
  email,
  profileName,
  wallet,
  walletLoading,
  orderAgain,
  onOrderAgain,
  onSignOut,
}: {
  email: string | null | undefined
  profileName: string | null
  wallet: Wallet | null
  walletLoading: boolean
  orderAgain: OrderAgainOffer | null
  onOrderAgain: () => void
  onSignOut: () => void
}) {
  const name = firstName(profileName, email) ?? null
  const balance = wallet?.balance ?? 0
  const progress = wallet?.tier_progress_pct ?? 0
  const toNext = wallet?.points_to_next_tier ?? null

  return (
    <section
      aria-label="Account overview"
      className="relative overflow-hidden rounded-3xl border border-zinc-200 bg-zinc-50 dark:border-white/10 dark:bg-[#171515]"
    >
      {/* One warm wash behind the points figure: gold is the loyalty colour only. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-32 -top-40 h-80 w-80 rounded-full bg-brand-yellow/10 blur-3xl"
      />

      <div className="relative grid gap-8 p-6 sm:p-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,20rem)] lg:items-end">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <h1 className="text-2xl font-bold tracking-tight text-brand-dark dark:text-white sm:text-3xl">
              {name ? `${greeting(new Date())}, ${name}` : 'Your account'}
            </h1>
            {wallet?.tier && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-brand-yellow/30 bg-brand-yellow/10 px-2.5 py-1 text-xs font-semibold text-amber-700 dark:text-brand-yellow">
                <Sparkles size={12} aria-hidden="true" />
                {wallet.tier.name}
              </span>
            )}
          </div>
          <p className="mt-1 truncate text-sm text-zinc-500 dark:text-zinc-400">{email}</p>

          <div className="mt-6 max-w-sm">
            <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Points balance</p>
            {walletLoading && !wallet ? (
              <div className="mt-1 h-11 w-32 animate-pulse rounded-lg bg-zinc-200 dark:bg-white/10" />
            ) : (
              <p className="mt-0.5 text-4xl font-bold tabular-nums tracking-tight text-brand-dark dark:text-white">
                {balance.toLocaleString('en-GB')}
                <span className="ml-1.5 text-sm font-medium text-zinc-500 dark:text-zinc-400">pts</span>
              </p>
            )}
            <div className="mt-3">
              <Hairline />
              <div
                role="progressbar"
                aria-label="Progress to the next loyalty tier"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={progress}
                aria-valuetext={
                  toNext === null
                    ? 'Top tier reached'
                    : `${toNext.toLocaleString('en-GB')} points to ${wallet?.next_tier?.name ?? 'the next tier'}`
                }
                className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-white/10"
              >
                <div
                  className="h-full rounded-full bg-brand-yellow transition-[width] duration-500 ease-out motion-reduce:transition-none"
                  style={{ width: `${progress}%` }}
                />
              </div>
              <p className="mt-2 text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
                {wallet === null
                  ? 'Loading your loyalty progress'
                  : toNext === null
                    ? 'Top tier reached'
                    : toNext === 0
                      ? `Ready for ${wallet.next_tier?.name ?? 'the next tier'}`
                      : `${toNext.toLocaleString('en-GB')} to ${wallet.next_tier?.name ?? 'next tier'}`}
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-2.5">
          {orderAgain ? (
            <button
              type="button"
              onClick={onOrderAgain}
              disabled={orderAgain.busy}
              className="group flex min-h-[44px] w-full items-center justify-between gap-3 rounded-xl bg-brand-red px-4 py-3 text-left text-sm font-semibold text-white transition-colors hover:bg-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-50 disabled:opacity-60 dark:focus-visible:ring-offset-[#171515] active:scale-[0.99]"
            >
              <span className="inline-flex items-center gap-2">
                <RefreshCw size={15} className={orderAgain.busy ? 'animate-spin' : ''} aria-hidden="true" />
                Order again
              </span>
              <span className="shrink-0 text-xs font-normal tabular-nums text-white/80">
                {orderAgain.itemCount} {orderAgain.itemCount === 1 ? 'item' : 'items'} · £{orderAgain.total.toFixed(2)}
              </span>
            </button>
          ) : (
            <Link
              href="/order"
              className="inline-flex min-h-[44px] w-full items-center justify-between gap-3 rounded-xl bg-brand-red px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-50 dark:focus-visible:ring-offset-[#171515] active:scale-[0.99]"
            >
              Start an order
              <ArrowRight size={16} aria-hidden="true" />
            </Link>
          )}

          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl border border-transparent px-4 py-2 text-xs font-medium text-zinc-500 transition-colors hover:border-zinc-200 hover:text-brand-dark dark:text-zinc-500 dark:hover:border-white/10 dark:hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red"
          >
            <LogOut size={13} aria-hidden="true" />
            Sign out
          </button>
        </div>
      </div>
    </section>
  )
}
