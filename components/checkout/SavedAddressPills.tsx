'use client'

import { Home, Briefcase, MapPin, Plus } from 'lucide-react'
import type { SavedAddress } from './use-checkout-state'

/**
 * The saved addresses a signed-in customer can send this order to, as one row of pills.
 *
 * Clicking a pill fills the address fields and re-checks the delivery zone, so the fee
 * badge is right immediately. "+ Use a different address" clears the address so they can
 * type a new one — the name, phone and email stay, because those are the customer rather
 * than the address. A guest never renders this at all.
 */
export function SavedAddressPills({
  addresses,
  selectedId,
  onSelect,
  onUseDifferent,
}: {
  addresses: SavedAddress[]
  selectedId: string | null
  onSelect: (id: string) => void
  onUseDifferent: () => void
}) {
  if (addresses.length === 0) return null

  const iconFor = (label: string) =>
    /home/i.test(label) ? Home : /work|office/i.test(label) ? Briefcase : MapPin

  return (
    <div className="mb-3">
      <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
        Send to a saved address
      </p>
      <div className="flex flex-wrap gap-1.5">
        {addresses.map((address) => {
          const Icon = iconFor(address.label)
          const selected = address.id === selectedId
          return (
            <button
              key={address.id}
              type="button"
              onClick={() => onSelect(address.id)}
              aria-pressed={selected}
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red ${
                selected
                  ? 'border-brand-red bg-brand-red/10 text-brand-red'
                  : 'border-zinc-200 text-zinc-600 hover:border-zinc-300 hover:bg-zinc-50 dark:border-white/10 dark:text-zinc-300 dark:hover:border-white/20 dark:hover:bg-white/[0.04]'
              }`}
            >
              <Icon size={13} aria-hidden="true" />
              <span className="truncate">
                {address.label} · <span className="tabular-nums">{address.postcode}</span>
              </span>
            </button>
          )
        })}
        <button
          type="button"
          onClick={onUseDifferent}
          aria-pressed={selectedId === null}
          className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-dashed px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red ${
            selectedId === null
              ? 'border-brand-red text-brand-red'
              : 'border-zinc-300 text-zinc-500 hover:border-zinc-400 hover:text-zinc-700 dark:border-white/15 dark:text-zinc-400 dark:hover:border-white/25 dark:hover:text-white'
          }`}
        >
          <Plus size={13} aria-hidden="true" />
          Use a different address
        </button>
      </div>
    </div>
  )
}
