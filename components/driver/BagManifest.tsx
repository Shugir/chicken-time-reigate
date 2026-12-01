'use client'

import { useState } from 'react'
import { ChevronDown, ShoppingBag } from 'lucide-react'
import type { PackingLine } from '@/lib/orders/packing-view'
import { bagManifest, type DriverOrderItem } from '@/lib/driver/view'

/** Above this many lines the manifest folds, so Navigate stays one thumb-swipe away. */
export const BAG_MANIFEST_COLLAPSE_AT = 5

/** One grouped line: quantity, name, then its customisations in a colour that reads fast. */
function Line({ line }: { line: PackingLine }) {
  return (
    <li className="flex flex-col gap-0.5">
      <div className="flex items-baseline gap-2">
        <span className="text-base font-black text-white tabular-nums shrink-0">{line.quantity}×</span>
        <span className="text-sm font-semibold text-white leading-snug break-words">{line.name}</span>
      </div>
      {line.customisations.length > 0 && (
        <ul className="pl-7 space-y-0.5">
          {line.customisations.map((c) => (
            <li
              key={c}
              className={`text-[11px] font-black uppercase tracking-wide break-words ${
                c.startsWith('NO ') ? 'text-red-400' : 'text-emerald-400'
              }`}
            >
              {c}
            </li>
          ))}
        </ul>
      )}
      {line.notes && (
        <p className="ml-7 text-[11px] font-bold text-yellow-300 bg-yellow-400/10 px-2 py-1 rounded leading-snug break-words">
          {line.notes}
        </p>
      )}
    </li>
  )
}

/**
 * The packer's view of the bag, on the driver's phone.
 *
 * Every grouping rule lives in lib/orders/packing-view (via ticket-model), so this card and
 * the kitchen board can never disagree about what is in a box. Only the presentation is
 * decided here: the chip and a headline of what is inside are always visible, and the full
 * contents fold once the order is long enough that an expanded list would push Navigate and
 * Mark Delivered off the screen.
 */
export default function BagManifest({
  items,
  dealNames,
}: {
  items: DriverOrderItem[]
  dealNames?: Record<string, string>
}) {
  const { ticket, chip } = bagManifest({ order_items: items, customer_notes: null }, dealNames)
  const lineCount = ticket.packs.reduce((s, p) => s + p.lines.length, 0) + ticket.individuals.lines.length
  const collapsible = lineCount > BAG_MANIFEST_COLLAPSE_AT
  const [open, setOpen] = useState(false)
  const expanded = !collapsible || open

  // What is in the bag at a glance while folded: the deal titles and the individual
  // item names, without quantities or customisations.
  const dealTitles = ticket.packs.map((p) => p.name)
  const individualNames = ticket.individuals.lines.map((l) => l.name)
  const headline = [...dealTitles, ...individualNames].join(' · ')

  return (
    <section
      aria-label="Bag check"
      data-bag-manifest
      className="rounded-2xl border-2 border-white/15 bg-black/30 px-4 py-3"
    >
      <div className="flex items-start gap-3">
        <ShoppingBag className="w-5 h-5 text-white shrink-0 mt-0.5" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-black uppercase tracking-widest text-white/50 leading-none">Bag check</p>
          <p className="text-sm font-black text-white leading-snug mt-1 break-words" data-bag-chip>
            {chip.label}
          </p>
          {collapsible && headline && (
            <p className="text-[11px] text-white/45 leading-snug mt-0.5 break-words" data-bag-headline>
              {headline}
            </p>
          )}
        </div>
        {collapsible && (
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-controls={`bag-${items[0]?.id ?? 'items'}`}
            className="min-h-11 min-w-11 shrink-0 inline-flex items-center gap-1 rounded-xl bg-white/10 px-3 text-xs font-black text-white active:bg-white/20"
          >
            {open ? 'Hide' : 'Show'}
            <ChevronDown className={`w-4 h-4 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
          </button>
        )}
      </div>

      {expanded && (
        <div id={`bag-${items[0]?.id ?? 'items'}`} className="mt-3 space-y-2">
          {ticket.packs.map((pack) => (
            <div
              key={`${pack.dealId}#${pack.instance ?? ''}`}
              className="rounded-xl border border-brand-red/40 bg-brand-red/5 px-3 py-2"
              data-bag-pack
            >
              <p className="text-[11px] font-black uppercase tracking-widest text-red-300 break-words">
                {pack.name}
                {pack.quantity > 1 && <span className="ml-1 tabular-nums text-white/60">×{pack.quantity}</span>}
              </p>
              <ul className="mt-1.5 space-y-1.5">
                {pack.lines.map((line) => <Line key={line.key} line={line} />)}
              </ul>
            </div>
          ))}

          {ticket.individuals.lines.length > 0 && (
            <div className="rounded-xl border border-white/15 bg-white/5 px-3 py-2" data-bag-individuals>
              <p className="text-[11px] font-black uppercase tracking-widest text-white/60">Individual items</p>
              <ul className="mt-1.5 space-y-1.5">
                {ticket.individuals.lines.map((line) => <Line key={line.key} line={line} />)}
              </ul>
            </div>
          )}

          {lineCount === 0 && (
            <p className="text-xs text-zinc-500">No items recorded on this order.</p>
          )}
        </div>
      )}
    </section>
  )
}
