'use client'

import { useState } from 'react'
import { ChevronDown, Loader2, Lock, Sparkles } from 'lucide-react'
import type { Summary } from '@/lib/checkout/summary'
import type { DealProblem } from '@/lib/checkout/deal-box'
import { VatReceiptLines } from '@/components/VatReceiptLines'
import { useVatDisplay } from '@/lib/use-vat-display'

const money = (n: number) => `£${n.toFixed(2)}`

/**
 * One deal, as the customer bought it: the deal price on one line, the contents
 * collapsed underneath. The individual unit prices are deliberately not shown —
 * they sum to more than the deal, and printing them is what made the summary
 * read as a bill for something nobody ordered.
 */
function DealCard({ deal }: { deal: Summary['deals'][number] }) {
  const [open, setOpen] = useState(false)
  const id = `deal-included-${deal.deal_id}`

  return (
    <li className="rounded-xl border border-zinc-200 bg-zinc-50/60 dark:border-white/10 dark:bg-white/[0.02]">
      <div className="flex items-start justify-between gap-3 px-3 py-2.5">
        <div className="min-w-0">
          <p className="text-sm font-medium text-brand-dark dark:text-white">
            <span className="tabular-nums">{deal.quantity}×</span> {deal.name}
          </p>
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            aria-controls={id}
            className="mt-1 inline-flex min-h-[24px] items-center gap-1 text-[11px] font-medium text-zinc-500 transition-colors hover:text-brand-dark dark:text-zinc-400 dark:hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red rounded"
          >
            {deal.included.length} {deal.included.length === 1 ? 'item' : 'items'} included
            <ChevronDown size={12} aria-hidden="true" className={open ? 'rotate-180 transition-transform' : 'transition-transform'} />
          </button>
        </div>
        <p className="shrink-0 text-sm font-semibold tabular-nums text-brand-dark dark:text-white">
          {money(deal.lineTotal)}
        </p>
      </div>
      <ul id={id} hidden={!open} className="space-y-0.5 border-t border-zinc-200/70 px-3 py-2 dark:border-white/10">
        {deal.included.map((unit) => (
          <li key={unit.name} className="flex justify-between text-xs text-zinc-500 dark:text-zinc-400">
            <span>
              <span className="tabular-nums">{unit.count}×</span> {unit.name}
            </span>
          </li>
        ))}
      </ul>
    </li>
  )
}

export function OrderSummary({
  summary,  deliveryLabel,
  deliveryFee,
  baseDeliveryFee,
  freeDeliveryApplied,
  isPickup,
  zoneKnown,
  promoDiscount,
  promoCode,
  autoPromo,
  autoDiscount,
  activeReward,
  rewardDiscount,
  vouchers,
  dealSaving,
  looseDeals,
  total,
  confirmDetails,
  confirmDetailsError,
  onConfirmChange,
  submitting,
  onPay,
  submitError,
  dealProblem,
  onRemoveDeal,
  storeClosed,
}: {
  summary: Summary
  deliveryLabel: string
  deliveryFee: number
  baseDeliveryFee: number
  freeDeliveryApplied: boolean
  isPickup: boolean
  zoneKnown: boolean
  promoDiscount: number
  promoCode: string | null
  autoPromo: boolean
  autoDiscount: number
  activeReward: { title: string; points_cost: number; benefit: string } | null
  rewardDiscount: number
  vouchers: { code: string; title: string; discount: number }[]
  /** The one canonical saving, the same figure the cart drawer shows. */
  dealSaving: number
  /** Deals the loose items complete. The subtotal is before these, so they are deducted. */
  looseDeals: { deal_id: string; name: string; savings: number }[]
  total: number
  confirmDetails: boolean
  confirmDetailsError: boolean
  onConfirmChange: (checked: boolean) => void
  submitting: boolean
  onPay: () => void
  submitError: string | null
  /** Deals in the basket that cannot be sold as they are; the order is refused until they go. */
  dealProblem: DealProblem | null
  onRemoveDeal: (dealId: string) => void
  storeClosed: boolean
}) {
  const vat = useVatDisplay()
  const showTotal = isPickup || zoneKnown

  return (
    <div className="rounded-2xl border border-zinc-200 bg-white dark:border-white/10 dark:bg-[#171515]">
      <div className="border-b border-zinc-200 px-4 py-3 dark:border-white/10">
        <h2 className="text-sm font-semibold text-brand-dark dark:text-white">Order summary</h2>
        <p className="mt-0.5 text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
          {summary.deals.reduce((s, d) => s + d.quantity, 0) + summary.standalone.reduce((s, r) => s + r.quantity, 0)} items
        </p>
      </div>

      <div className="max-h-[38vh] overflow-y-auto px-4 py-3 lg:max-h-[40vh]">
        <ul className="space-y-2">
          {summary.deals.map((deal) => (
            <DealCard key={deal.deal_id} deal={deal} />
          ))}

          {summary.standalone.map((row) => (
            <li key={row.key} className="flex items-start justify-between gap-3 py-0.5">
              <div className="min-w-0">
                <p className="text-sm text-brand-dark dark:text-zinc-200">
                  <span className="tabular-nums">{row.quantity}×</span> {row.name}
                </p>
                {row.options && (
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">{row.options}</p>
                )}
              </div>
              <p className="shrink-0 text-sm tabular-nums text-zinc-600 dark:text-zinc-300">
                {money(row.total)}
              </p>
            </li>
          ))}
        </ul>

        {dealSaving > 0 && (
          <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
            <Sparkles size={11} aria-hidden="true" />
            You&apos;re saving {money(dealSaving)} with deals
          </p>
        )}
      </div>

      <div className="space-y-1.5 border-t border-zinc-200 px-4 py-3 dark:border-white/10">
        <div className="flex justify-between text-sm text-zinc-600 dark:text-zinc-300">
          <span>Subtotal</span>
          <span className="tabular-nums">{money(summary.displaySubtotal)}</span>
        </div>

        {looseDeals.map((deal, i) => (
          <div key={`${deal.deal_id}-${i}`} className="flex justify-between text-sm text-emerald-600 dark:text-emerald-400">
            <span className="truncate pr-2">Deal: {deal.name}</span>
            <span className="shrink-0 tabular-nums">−{money(deal.savings)}</span>
          </div>
        ))}

        {promoDiscount > 0 && (
          <div className="flex justify-between text-sm text-emerald-600 dark:text-emerald-400">
            <span className="truncate pr-2">Promo {promoCode}</span>
            <span className="shrink-0 tabular-nums">−{money(promoDiscount)}</span>
          </div>
        )}

        {autoPromo && autoDiscount > 0 && (
          <div className="flex justify-between text-sm text-sky-600 dark:text-sky-400">
            <span>Flash deal</span>
            <span className="tabular-nums">−{money(autoDiscount)}</span>
          </div>
        )}

        {activeReward && (
          <div className="flex justify-between text-sm text-amber-700 dark:text-brand-yellow">
            <span className="truncate pr-2">
              {activeReward.title}
              <span className="ml-1 text-[11px] opacity-70">{activeReward.points_cost.toLocaleString('en-GB')} pts</span>
            </span>
            <span className="shrink-0 tabular-nums">
              {rewardDiscount > 0 ? `−${money(rewardDiscount)}` : activeReward.benefit}
            </span>
          </div>
        )}

        {vouchers.filter((v) => v.discount > 0).map((voucher) => (
          <div key={voucher.code} className="flex justify-between text-sm text-emerald-600 dark:text-emerald-400">
            <span className="truncate pr-2">Voucher: {voucher.title}</span>
            <span className="shrink-0 tabular-nums">−{money(voucher.discount)}</span>
          </div>
        ))}

        {dealSaving > 0 && (
          // Already reflected in the deal card's own price above, so this is a note,
          // not a deduction: showing "−" here next to the real discounts implies a
          // subtraction that the total does not make. Same figure as the pill above
          // and the cart drawer.
          <div className="flex items-center justify-between gap-2 text-sm text-emerald-600 dark:text-emerald-400">
            <span>You&apos;re saving with deals</span>
            <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold tabular-nums dark:bg-emerald-500/10">
              {money(dealSaving)}
            </span>
          </div>
        )}

        <div className="flex justify-between text-sm text-zinc-600 dark:text-zinc-300">
          <span>{deliveryLabel}</span>
          <span className="tabular-nums">
            {isPickup ? (
              <span className="font-semibold text-emerald-600 dark:text-emerald-400">Free</span>
            ) : !zoneKnown ? (
              '—'
            ) : freeDeliveryApplied ? (
              <span className="inline-flex items-center gap-1.5">
                <span className="text-zinc-400 line-through dark:text-zinc-500">{money(baseDeliveryFee)}</span>
                <span className="font-semibold text-emerald-600 dark:text-emerald-400">Free</span>
              </span>
            ) : (
              money(deliveryFee)
            )}
          </span>
        </div>

        <div className="flex items-baseline justify-between border-t border-zinc-200 pt-2.5 dark:border-white/10">
          <span className="text-sm font-semibold text-brand-dark dark:text-white">Total</span>
          <span className="text-xl font-bold tabular-nums text-brand-dark dark:text-white">
            {showTotal ? money(total) : '—'}
          </span>
        </div>
        {/* Display only: prices are VAT-inclusive, the charge is unchanged. */}
        {showTotal && <VatReceiptLines vat={vat} grossPence={Math.round(total * 100)} tone="muted" showNet={false} />}
      </div>

      <div className="space-y-3 border-t border-zinc-200 px-4 py-4 dark:border-white/10">
        <label className="flex cursor-pointer items-start gap-2.5 text-xs text-zinc-600 dark:text-zinc-300">
          <input
            type="checkbox"
            checked={confirmDetails}
            onChange={(e) => onConfirmChange(e.target.checked)}
            className={`mt-0.5 h-4 w-4 shrink-0 rounded border-zinc-300 accent-brand-red dark:border-white/20 ${
              confirmDetailsError && !confirmDetails ? 'ring-2 ring-red-500/60' : ''
            }`}
          />
          <span>
            I&apos;ve checked my details, delivery address and order — including any allergen notes.
          </span>
        </label>

        {confirmDetailsError && !confirmDetails && (
          <p role="alert" className="text-xs text-red-600 dark:text-red-400">
            Please confirm your details before paying.
          </p>
        )}

        {dealProblem && (
          <div role="alert" className="space-y-2 rounded-lg border border-red-500/20 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-300">
            <p>{dealProblem.error}</p>
            {dealProblem.deals.map((d) => (
              <button
                key={d.deal_id}
                type="button"
                onClick={() => onRemoveDeal(d.deal_id)}
                className="inline-flex min-h-[44px] w-full items-center justify-center rounded-lg border border-red-500/40 px-3 font-semibold transition-colors hover:bg-red-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red"
              >
                Remove {d.name}
              </button>
            ))}
          </div>
        )}

        {submitError && (
          <p role="alert" className="rounded-lg border border-red-500/20 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-300">
            {submitError}
          </p>
        )}

        <button
          type="button"
          onClick={onPay}
          disabled={submitting || storeClosed}
          className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-brand-red text-sm font-bold text-white transition-colors hover:bg-red-700 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#171515] active:scale-[0.99]"
        >
          {submitting ? (
            <>
              <Loader2 size={16} className="animate-spin" aria-hidden="true" />
              Placing order
            </>
          ) : showTotal ? (
            `Pay ${money(total)}`
          ) : (
            'Enter a postcode to pay'
          )}
        </button>

        <p className="flex items-center justify-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-500">
          <Lock size={10} aria-hidden="true" />
          Secure payment. Your details are never shared.
        </p>
      </div>
    </div>
  )
}
