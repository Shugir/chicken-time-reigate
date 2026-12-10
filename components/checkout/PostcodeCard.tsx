'use client'

import { Loader2, MapPin, Search } from 'lucide-react'
import type { DeliveryZone, SavedAddress } from './use-checkout-state'
import { SavedAddressPills } from './SavedAddressPills'
import { contactValue, useStoreSnapshot } from '@/lib/use-vat-display'

export function PostcodeCard({
  isPickup,
  postcode,
  onPostcodeChange,
  zone,
  zoneError,
  zoneLoading,
  onFindAddress,
  addressLookupLoading,
  savedAddresses = [],
  selectedAddressId = null,
  onSelectAddress,
  onUseDifferentAddress,
}: {
  isPickup: boolean
  postcode: string
  onPostcodeChange: (value: string) => void
  zone: DeliveryZone | null
  zoneError: string | null
  zoneLoading: boolean
  onFindAddress: () => void
  addressLookupLoading: boolean
  /** The signed-in customer's saved addresses; empty for a guest, who sees nothing extra. */
  savedAddresses?: SavedAddress[]
  selectedAddressId?: string | null
  onSelectAddress?: (id: string) => void
  onUseDifferentAddress?: () => void
}) {
  const storeAddress = contactValue(useStoreSnapshot()?.store_address)
  if (isPickup) {
    return (
      <section
        aria-labelledby="postcode-heading"
        className="rounded-2xl border border-zinc-200 bg-white p-5 dark:border-white/10 dark:bg-[#171515]"
      >
        <h2 id="postcode-heading" className="text-sm font-semibold text-brand-dark dark:text-white">
          Collection
        </h2>
        <p className="mt-1 flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
          <MapPin size={12} aria-hidden="true" />
          Chicken Time Reigate{storeAddress ? `, ${storeAddress}` : ''}
        </p>
      </section>
    )
  }

  return (
    <section
      aria-labelledby="postcode-heading"
      className="rounded-2xl border border-zinc-200 bg-white p-5 dark:border-white/10 dark:bg-[#171515]"
    >
      <h2 id="postcode-heading" className="text-sm font-semibold text-brand-dark dark:text-white">
        Where is it going?
      </h2>

      {onSelectAddress && onUseDifferentAddress && (
        <div className="mt-3">
          <SavedAddressPills
            addresses={savedAddresses}
            selectedId={selectedAddressId}
            onSelect={onSelectAddress}
            onUseDifferent={onUseDifferentAddress}
          />
        </div>
      )}

      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <div className="flex-1">
          <label htmlFor="postcode" className="mb-1.5 block text-xs font-medium text-zinc-500 dark:text-zinc-400">
            Postcode
          </label>
          <input
            id="postcode"
            type="text"
            inputMode="text"
            autoComplete="postal-code"
            value={postcode}
            onChange={(e) => onPostcodeChange(e.target.value.toUpperCase())}
            placeholder="RH2 9AE"
            aria-describedby="postcode-status"
            aria-invalid={Boolean(zoneError)}
            className={`min-h-[44px] w-full rounded-xl border bg-zinc-50 px-3.5 text-sm uppercase text-brand-dark placeholder:normal-case placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-brand-red dark:bg-black/30 dark:text-white ${
              zoneError
                ? 'border-red-500 focus:border-red-500'
                : 'border-zinc-300 focus:border-brand-red dark:border-white/10'
            }`}
          />
        </div>
        <button
          type="button"
          onClick={onFindAddress}
          disabled={addressLookupLoading || zoneLoading}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 self-end rounded-xl bg-zinc-900 px-4 text-sm font-semibold text-white transition-colors hover:bg-black disabled:opacity-60 dark:bg-white dark:text-brand-dark dark:hover:bg-zinc-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red sm:w-auto"
        >
          {addressLookupLoading ? (
            <Loader2 size={14} className="animate-spin" aria-hidden="true" />
          ) : (
            <Search size={14} aria-hidden="true" />
          )}
          Find address
        </button>
      </div>

      <p id="postcode-status" role="status" className="mt-2 min-h-[16px] text-xs">
        {zoneLoading ? (
          <span className="text-zinc-500 dark:text-zinc-400">Checking we deliver to you…</span>
        ) : zoneError ? (
          <span className="text-red-600 dark:text-red-400">{zoneError}</span>
        ) : zone ? (
          <span className="text-emerald-600 dark:text-emerald-400">
            We deliver here. Delivery £{Number(zone.delivery_fee).toFixed(2)}.
          </span>
        ) : null}
      </p>
    </section>
  )
}
