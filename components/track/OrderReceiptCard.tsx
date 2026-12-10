'use client'

import { Tag } from 'lucide-react'
import { groupOrderItems, type RawOrderItem } from '@/lib/track/group-order-items'
import { buildPackingView } from '@/lib/orders/packing-view'
import { dealPricesOf } from '@/lib/orders/ticket-model'
import { VatReceiptLines } from '@/components/VatReceiptLines'
import { useVatDisplay } from '@/lib/use-vat-display'

const surface =
  'rounded-2xl border border-zinc-200 bg-white dark:border-white/10 dark:bg-zinc-900/60'

const gbp = (n: number) => `£${n.toFixed(2)}`

export interface OrderReceiptCardProps {
  items: RawOrderItem[]
  totalAmount: number
  /** The deals the server matched, so a deal box can be named and its saving shown. */
  appliedDeals?: { deal_id: string; name: string; type: string; savings: number }[] | null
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
export function OrderReceiptCard({ items, totalAmount, appliedDeals }: OrderReceiptCardProps) {
  const total = Number(totalAmount) || 0
  const vat = useVatDisplay()
  const { rows, rowsSum, dealPricingApplied } = groupOrderItems(items, total)
  const showLinePrices = !dealPricingApplied
  // Deal boxes and standalone items, so the customer recognises what each pack held.
  // /api/track returns the raw rows, so ids are filled in when the select carries them.
  const view = buildPackingView(
    items.map((item, index) => ({
      id: item.id ?? `row-${index}`,
      item_name: item.item_name,
      quantity: item.quantity,
      unit_price: item.unit_price,
      notes: item.notes ?? null,
      deal_id: item.deal_id ?? null,
      deal_instance: item.deal_instance ?? null,
    })),
    { dealPrices: dealPricesOf(items) },
  )
  const dealName = (dealId: string) => appliedDeals?.find((d) => d.deal_id === dealId)?.name ?? 'Deal'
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

      {view.packs.length > 0 && (
        <div className="mt-4 rounded-xl border border-zinc-200 bg-zinc-50/60 p-3 dark:border-white/10 dark:bg-white/[0.03]">
          <p className="text-[11px] font-bold uppercase tracking-widest text-zinc-500 dark:text-zinc-400">
            Deal packs
          </p>
          {view.packs.map((pack) => (
            <div key={`${pack.dealId}#${pack.instance ?? ''}`} className="mt-2">
              <p className="text-xs font-semibold text-brand-dark dark:text-zinc-200">
                {pack.quantity}× {dealName(pack.dealId)}
              </p>
              <ul className="mt-1 space-y-0.5 border-l-2 border-zinc-200 pl-2 dark:border-white/10">
                {pack.lines.map((line) => (
                  <li key={line.key} className="text-[11px] text-zinc-600 dark:text-zinc-400">
                    <span className="tabular-nums">{line.quantity}×</span> {line.name}
                    {line.customisations.length > 0 && (
                      <span className="text-zinc-500 dark:text-zinc-500"> · {line.customisations.join(' · ')}</span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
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
        <VatReceiptLines vat={vat} grossPence={Math.round(total * 100)} tone="muted" showNet={false} />
      </div>
    </section>
  )
}
