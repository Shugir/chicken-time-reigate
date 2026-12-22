'use client'

import Link from 'next/link'
import { Clock, Shield, ShoppingBag, Star, Tag, Ticket, User as UserIcon, type LucideIcon } from 'lucide-react'
import type { TabId } from './types'

const TABS: { id: TabId; label: string; icon: LucideIcon }[] = [
  { id: 'active', label: 'Active', icon: Clock },
  { id: 'history', label: 'History', icon: ShoppingBag },
  { id: 'offers', label: 'Offers', icon: Tag },
  { id: 'rewards', label: 'Rewards', icon: Star },
  { id: 'profile', label: 'Profile', icon: UserIcon },
  { id: 'account', label: 'Account', icon: Shield },
]

/**
 * Vertical rail from lg up, a scrollable pill strip below it. Six tabs do not fit
 * a phone width, so the mobile version scrolls instead of squeezing the labels.
 */
export function AccountTabs({
  active,
  counts,
  onChange,
}: {
  active: TabId
  counts: Partial<Record<TabId, number>>
  onChange: (tab: TabId) => void
}) {
  function handleKeyDown(e: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0
    if (!step) return
    e.preventDefault()
    const next = TABS[(index + step + TABS.length) % TABS.length]
    onChange(next.id)
    document.getElementById(`account-tab-${next.id}`)?.focus()
  }

  return (
    <>
      {/* Desktop rail */}
      <nav aria-label="Account sections" className="hidden lg:block">
        <ul role="tablist" aria-orientation="vertical" className="sticky top-24 space-y-0.5">
          {TABS.map(({ id, label, icon: Icon }, index) => {
            const selected = active === id
            const count = counts[id]
            return (
              <li key={id} role="presentation">
                <button
                  type="button"
                  id={`account-tab-${id}`}
                  role="tab"
                  aria-selected={selected}
                  aria-controls={`account-panel-${id}`}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => onChange(id)}
                  onKeyDown={(e) => handleKeyDown(e, index)}
                  className={`group relative flex min-h-[44px] w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red ${
                    selected
                      ? 'bg-zinc-100 text-brand-dark dark:bg-white/[0.07] dark:text-white'
                      : 'text-zinc-600 hover:bg-zinc-50 hover:text-brand-dark dark:text-zinc-400 dark:hover:bg-white/[0.04] dark:hover:text-white'
                  }`}
                >
                  {selected && (
                    <span
                      aria-hidden="true"
                      className="absolute left-0 top-1/2 h-5 w-0.5 -translate-y-1/2 rounded-full bg-brand-red"
                    />
                  )}
                  <Icon size={15} aria-hidden="true" className={selected ? 'text-brand-red' : ''} />
                  <span className="flex-1">{label}</span>
                  {count ? (
                    <span className="rounded-full bg-brand-red/15 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-brand-red dark:text-red-400">
                      {count}
                    </span>
                  ) : null}
                </button>
              </li>
            )
          })}
        </ul>
        <Link
          href="/account/vouchers"
          className="mt-0.5 flex min-h-[44px] items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-zinc-600 transition-colors hover:bg-zinc-50 hover:text-brand-dark dark:text-zinc-400 dark:hover:bg-white/[0.04] dark:hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red"
        >
          <Ticket size={15} aria-hidden="true" />
          Vouchers
        </Link>
      </nav>

      {/* Mobile strip */}
      <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 lg:hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {/* First, so it is on screen without scrolling the strip. */}
        <Link
          href="/account/vouchers"
          className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-zinc-200 px-3.5 text-xs font-semibold text-zinc-600 dark:border-white/10 dark:text-zinc-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-red"
        >
          <Ticket size={13} aria-hidden="true" />
          Vouchers
        </Link>
        <ul role="tablist" aria-label="Account sections" className="flex w-max gap-1.5">
          {TABS.map(({ id, label, icon: Icon }) => {
            const selected = active === id
            const count = counts[id]
            return (
              <li key={id} role="presentation">
                <button
                  type="button"
                  id={`account-tab-mobile-${id}`}
                  role="tab"
                  aria-selected={selected}
                  aria-controls={`account-panel-${id}`}
                  onClick={() => onChange(id)}
                  className={`inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red ${
                    selected
                      ? 'bg-brand-dark text-white dark:bg-white dark:text-brand-dark'
                      : 'border border-zinc-200 text-zinc-600 dark:border-white/10 dark:text-zinc-300'
                  }`}
                >
                  <Icon size={13} aria-hidden="true" />
                  {label}
                  {count ? (
                    <span className="tabular-nums opacity-70">{count}</span>
                  ) : null}
                </button>
              </li>
            )
          })}
        </ul>
      </div>
    </>
  )
}
