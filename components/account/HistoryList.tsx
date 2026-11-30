'use client'

import { useMemo, useState } from 'react'
import { ChevronDown, Receipt, RefreshCw, Search, ShoppingBag } from 'lucide-react'
import { orderJourney } from '@/lib/track/journey'
import { groupAccountLines } from '@/lib/account/group-lines'
import { formatDateMedium, formatTime } from '@/lib/utils/format-date'
import type { Order } from './types'
import { EmptyState, inputClass } from './ui'

type Range = 'all' | '30' | '90'

const RANGES: { id: Range; label: string; days: number | null }[] = [
  { id: 'all', label: 'All time', days: null },
  { id: '30', label: '30 days', days: 30 },
  { id: '90', label: '90 days', days: 90 },
]

function matchesSearch(order: Order, query: string): boolean {
  if (!query) return true
  const q = query.toLowerCase()
  const haystack = [
    order.id.slice(-6),
    order.id,
    ...order.order_items.map((i) => i.item_name),
    order.promo_code_used ?? '',
  ]
    .join(' ')
    .toLowerCase()
  return haystack.includes(q)
}

function withinRange(order: Order, days: number | null, now: Date): boolean {
  if (days === null) return true
  const cutoff = now.getTime() - days * 86_400_000
  return new Date(order.created_at).getTime() >= cutoff
}

export function HistoryList({
  orders,
  loading,
  onReorder,
  onPrintReceipt,
  reorderBusyId,
}: {
  orders: Order[]
  loading: boolean
  onReorder: (order: Order) => void
  onPrintReceipt: (order: Order) => void
  reorderBusyId: string | null
}) {
  const [query, setQuery] = useState('')
  const [range, setRange] = useState<Range>('all')
  const [expanded, setExpanded] = useState<string | null>(null)
  const now = useMemo(() => new Date(), [])

  const days = RANGES.find((r) => r.id === range)?.days ?? null
  const visible = useMemo(
    () => orders.filter((o) => matchesSearch(o, query.trim()) && withinRange(o, days, now)),
    [orders, query, days, now],
  )

  if (loading) {
    return (
      <div className="space-y-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-20 animate-pulse rounded-2xl bg-zinc-200 dark:bg-white/[0.06]" />
        ))}
      </div>
    )
  }

  if (orders.length === 0) {
    return (
      <EmptyState
        icon={<ShoppingBag size={20} />}
        title="No past orders yet"
        body="Your completed orders will appear here, with one-click reorder for anything you had before."
      />
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <label className="relative flex-1">
          <span className="sr-only">Search your orders</span>
          <Search size={14} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by item, order number or promo code"
            className={`${inputClass} pl-9`}
          />
        </label>
        <div role="group" aria-label="Date range" className="flex gap-1 rounded-xl border border-zinc-200 p-1 dark:border-white/10">
          {RANGES.map((r) => (
            <button
              key={r.id}
              type="button"
              aria-pressed={range === r.id}
              onClick={() => setRange(r.id)}
              className={`min-h-[32px] flex-1 whitespace-nowrap rounded-lg px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red ${
                range === r.id
                  ? 'bg-brand-dark text-white dark:bg-white dark:text-brand-dark'
                  : 'text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-white/[0.06]'
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {visible.length === 0 ? (
        <p className="rounded-2xl border border-zinc-200 px-4 py-8 text-center text-sm text-zinc-500 dark:border-white/10 dark:text-zinc-400">
          No orders match that search.
        </p>
      ) : (
        <ul className="space-y-2.5">
          {visible.map((order) => {
            const open = expanded === order.id
            const grouped = groupAccountLines(order.order_items, Number(order.total_amount))
            // Counted in lines, not exploded deal rows: a 3-item deal stored as 18
            // rows must not read as "18 items".
            const itemCount = grouped.lines.length
            return (
              <li
                key={order.id}
                className="rounded-2xl border border-zinc-200 bg-white dark:border-white/10 dark:bg-zinc-900/60"
              >
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3.5">
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 text-sm font-semibold tabular-nums text-brand-dark dark:text-white">
                      #{order.id.slice(-6).toUpperCase()}
                      <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-semibold text-zinc-600 dark:bg-white/[0.06] dark:text-zinc-400">
                        {/* The same model /track and the Active card read, so a declined
                            order is called Declined here too, not "Rejected". */}
                        {orderJourney({
                          status: order.status,
                          delivery_status: order.delivery_status,
                          order_type: order.order_type,
                          rejection_reason: order.rejection_reason ?? null,
                        }).badge}
                      </span>
                    </p>
                    <p className="mt-0.5 truncate text-xs text-zinc-500 dark:text-zinc-400">
                      <span className="tabular-nums">{formatDateMedium(order.created_at)}</span>
                      <span aria-hidden="true"> · </span>
                      <span className="tabular-nums">{formatTime(order.created_at)}</span>
                      <span aria-hidden="true"> · </span>
                      <span className="tabular-nums">
                        {itemCount} {itemCount === 1 ? 'item' : 'items'}
                      </span>
                      {order.order_items.length > 0 && <span> · {order.order_items.slice(0, 2).map((i) => i.item_name).join(', ')}{order.order_items.length > 2 ? '…' : ''}</span>}
                    </p>
                    {order.rejection_reason && (
                      <p className="mt-1 text-xs font-medium text-red-600 dark:text-red-400">
                        Reason: {order.rejection_reason}
                      </p>
                    )}
                  </div>

                  <p className="text-sm font-bold tabular-nums text-brand-dark dark:text-white">
                    £{Number(order.total_amount).toFixed(2)}
                  </p>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setExpanded(open ? null : order.id)}
                      aria-expanded={open}
                      aria-controls={`receipt-${order.id}`}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-zinc-600 transition-colors hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red"
                    >
                      Receipt
                      <ChevronDown size={13} aria-hidden="true" className={open ? 'rotate-180 transition-transform' : 'transition-transform'} />
                    </button>
                    <button
                      type="button"
                      onClick={() => onReorder(order)}
                      disabled={reorderBusyId === order.id}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-brand-red/10 px-2.5 text-xs font-semibold text-brand-red transition-colors hover:bg-brand-red/15 disabled:opacity-50 dark:text-red-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red"
                    >
                      <RefreshCw size={12} className={reorderBusyId === order.id ? 'animate-spin' : ''} aria-hidden="true" />
                      Reorder
                    </button>
                  </div>
                </div>

                {open && (
                  <div id={`receipt-${order.id}`} className="border-t border-zinc-100 px-4 py-4 dark:border-white/[0.07]">
                    <ul className="space-y-1.5">
                      {grouped.lines.map((line) => (
                        <li key={line.key} className="flex items-start justify-between gap-3 text-xs">
                          <span className="text-zinc-600 dark:text-zinc-300">
                            <span className="tabular-nums">{line.quantity}×</span> {line.name}
                            {line.note && (
                              <span className="block text-[11px] text-emerald-600 dark:text-emerald-400">{line.note}</span>
                            )}
                            {line.modifiers.length > 0 && (
                              <span className="block text-[11px] text-zinc-500">{line.modifiers.join(' · ')}</span>
                            )}
                          </span>
                          {/* Deal pricing makes the lines add up to more than was
                              charged, so prices are hidden rather than contradictory. */}
                          {!grouped.dealPricingApplied && (
                            <span className="shrink-0 tabular-nums text-zinc-500 dark:text-zinc-400">
                              £{line.total.toFixed(2)}
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>

                    {(order.promo_code_used || (order.applied_deals ?? []).length > 0) && (
                      <p className="mt-2 text-[11px] text-emerald-600 dark:text-emerald-400">
                        {order.promo_code_used && Number(order.discount_applied) > 0 && (
                          <span className="tabular-nums">{order.promo_code_used} −£{Number(order.discount_applied).toFixed(2)} </span>
                        )}
                        {(order.applied_deals ?? []).map((d) => (
                          <span key={d.deal_id} className="tabular-nums">{d.name} −£{d.savings.toFixed(2)} </span>
                        ))}
                      </p>
                    )}

                    <button
                      type="button"
                      onClick={() => onPrintReceipt(order)}
                      className="mt-3 inline-flex min-h-[32px] items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-zinc-500 transition-colors hover:text-brand-dark dark:hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red"
                    >
                      <Receipt size={12} aria-hidden="true" />
                      Print receipt
                    </button>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
