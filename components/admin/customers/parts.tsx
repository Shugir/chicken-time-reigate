'use client'

import { useState, type ReactNode } from 'react'
import { MARKETING_LABEL, type CustomerRow } from '@/lib/customers/console'
import type { NormalizedAddress } from '@/lib/account/address-book'
import type { ActionDetail, Tier } from '@/lib/customers/console'
import type { VoucherWallet } from '@/lib/vouchers/wallet'
import { quietButton } from '@/components/admin/vouchers/shared'

/** What GET /api/admin/customers/[id] returns. */
export interface CustomerDetail {
  customer: CustomerRow
  notes: string
  addresses: (NormalizedAddress & { id: string })[]
  ledger: { id: string; order_id: string | null; points: number; type: string; note: string | null; created_at: string }[]
  wallet: VoucherWallet
  orders: {
    id: string; short_ref: string; created_at: string; status: string; order_type: string | null
    total_amount: number; refunded_amount: number; refund_status: 'partial' | 'full' | null; refundable: boolean
  }[]
  actions: { id: string; action: string; detail: ActionDetail; actor_email: string; created_at: string }[]
  tiers: Tier[]
  /** Why this staff member may not change the account, or null. */
  locked: string | null
}

/** Runs one change for the panel: reloads it, then says what happened or why not. True when it worked. */
export type RunChange = (change: () => Promise<unknown>, done: string) => Promise<boolean>
export interface TabProps { data: CustomerDetail; run: RunChange }

const badge = 'inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-semibold'
export function CustomerBadges({ customer: c }: { customer: CustomerRow }) {
  return (
    <>
      {c.is_suspended && <span className={`${badge} bg-red-500/20 text-red-300`}>Suspended</span>}
      {c.staff_role && <span className={`${badge} bg-blue-500/20 text-blue-300`}>Staff</span>}
      {c.orders >= 5 && <span className={`${badge} bg-white/10 text-white`}>VIP regular</span>}
      {c.tier_name && <span className={`${badge} bg-brand-yellow/15 text-brand-yellow`}>{c.tier_name}</span>}
      <span className={`${badge} ${c.marketing === 'opted_in' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-zinc-800 text-zinc-300'}`}>
        Marketing: {MARKETING_LABEL[c.marketing].toLowerCase()}
      </span>
    </>
  )
}

export const Card = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="space-y-3 rounded-xl border border-white/8 bg-[#0f0d0d] p-4">
    <h3 className="text-sm font-bold text-white">{title}</h3>
    {children}
  </section>
)

/** A long list a page at a time. */
export function MoreList<T>({ items, empty, children }: { items: T[]; empty: string; children: (item: T) => ReactNode }) {
  const [shown, setShown] = useState(20)
  if (items.length === 0) return <p className="text-sm text-zinc-400">{empty}</p>
  return (
    <>
      <ul className="divide-y divide-white/8">{items.slice(0, shown).map(children)}</ul>
      {items.length > shown && (
        <button type="button" className={`${quietButton} w-full`} onClick={() => setShown(shown + 50)}>
          Show more ({(items.length - shown).toLocaleString('en-GB')} left)
        </button>
      )}
    </>
  )
}
