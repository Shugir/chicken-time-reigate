'use client'

import { Tag } from 'lucide-react'
import { groupOrderItems, type RawOrderItem } from '@/lib/track/group-order-items'

const surface =
  'rounded-2xl border border-zinc-200 bg-white dark:border-white/10 dark:bg-zinc-900/60'

const gbp = (n: number) => `£${n.toFixed(2)}`

export interface OrderReceiptCardProps {
  items: RawOrderItem[]
  totalAmount: number
}

/**
 * What was ordered and what was paid.
 *
 * A deal is stored as one row per unit, priced at menu price, so those rows sum
 * to more than the deal cost. Showing a price against each would put a figure
 * above the total the customer actually paid. When that happens the lines carry
 * quantities only, and a note explains why. When the lines do add up, they show
 * real prices, because then those prices are true.
 */
export function OrderReceiptCard({ items, totalAmount }: OrderReceiptCardProps) {
  const total = Number(totalAmount) || 0
  const { rows, rowsSum, dealPricingApplied } = groupOrderItems(items, total)
  const showLinePrices = !dealPricingApplied
  // Distinct lines, not summed units: a deal stored as 21 rows is 5 things ordered.
  const lineCount = rows.length

  return (
    <section className={`${surface} p-5 sm:p-6`} aria-labelledby="receipt-heading">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="receipt-heading" className="text-base font-semibold tracking-tight text-brand-dark dark:text-white">
          Your order
        </h2>
        <span className="tabular-nums text-xs text-zinc-500 dark:text-zinc-400">
          {lineCount} {lineCount === 1 ? 'line' : 'lines'}
        </span>
      </div>

      {rows.length === 0 ? (
        <p className="mt-4 text-sm text-zinc-500 dark:text-zinc-400">
          The item list is not available for this order. The total below is what you paid.
        </p>
      ) : (
        <ul className="mt-4 divide-y divide-zinc-100 dark:divide-white/[0.07]">
          {rows.map((row) => (
            <li key={row.key} className="flex items-start justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <p className="text-sm text-brand-dark dark:text-zinc-200">
                  <span className="tabular-nums">{row.quantity}×</span> {row.name}
                </p>
                {row.note && (
                  <p className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 dark:text-brand-yellow">
                    <Tag size={10} aria-hidden="true" />
                    {row.note}
                  </p>
                )}
              </div>
              {showLinePrices && (
                <span className="shrink-0 tabular-nums text-sm text-zinc-500 dark:text-zinc-400">
                  {row.total === 0 ? 'Free' : gbp(row.total)}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}

      <div className="mt-3 border-t border-zinc-200 pt-3 dark:border-white/10">
        {dealPricingApplied && (
          <div className="mb-3 rounded-xl border border-brand-yellow/25 bg-brand-yellow/[0.07] px-3 py-2.5">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-800 dark:text-brand-yellow">
              <Tag size={12} aria-hidden="true" />
              Deal pricing applied
            </p>
            <p className="mt-0.5 text-[11px] text-amber-800/80 dark:text-brand-yellow/70">
              Items at menu price come to {gbp(rowsSum)}. Your deal brought it down to {gbp(total)}.
            </p>
          </div>
        )}

        <div className="flex items-baseline justify-between gap-3">
          <span className="text-sm font-semibold text-brand-dark dark:text-white">Total paid</span>
          <span className="text-lg font-bold tabular-nums text-brand-dark dark:text-white">{gbp(total)}</span>
        </div>
      </div>
    </section>
  )
}
