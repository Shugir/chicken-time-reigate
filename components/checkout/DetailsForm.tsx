'use client'

import { CheckCircle2 } from 'lucide-react'

const field =
  'min-h-[44px] w-full rounded-xl border bg-zinc-50 px-3.5 text-sm text-brand-dark placeholder:text-zinc-500 ' +
  'focus:border-brand-red focus:outline-none focus:ring-2 focus:ring-brand-red dark:bg-black/30 dark:text-white'
const fieldBorder = 'border-zinc-300 dark:border-white/10'
const label = 'mb-1.5 block text-xs font-medium text-zinc-500 dark:text-zinc-400'

export interface DetailsValues {
  customerName: string
  customerEmail: string
  customerPhone: string
  addressLine1: string
  city: string
  county: string
  customerNotes: string
  addressAutoFilled: boolean
}

export function DetailsForm({
  values,
  isPickup,
  onChange,
  saveAddress,
}: {
  values: DetailsValues
  isPickup: boolean
  onChange: (patch: Partial<DetailsValues>) => void
  /** Only supplied for a signed-in customer typing a new address; null hides the toggle. */
  saveAddress?: { checked: boolean; onChange: (next: boolean) => void } | null
}) {
  return (
    <section
      aria-labelledby="details-heading"
      className="rounded-2xl border border-zinc-200 bg-white p-5 dark:border-white/10 dark:bg-[#171515]"
    >
      <h2 id="details-heading" className="text-sm font-semibold text-brand-dark dark:text-white">
        Your details
      </h2>

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="customer-name" className={label}>
            Full name
          </label>
          <input
            id="customer-name"
            type="text"
            autoComplete="name"
            value={values.customerName}
            onChange={(e) => onChange({ customerName: e.target.value })}
            className={`${field} ${fieldBorder}`}
            placeholder="Jane Smith"
          />
        </div>

        <div>
          <label htmlFor="customer-phone" className={label}>
            Phone
          </label>
          <input
            id="customer-phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            value={values.customerPhone}
            onChange={(e) => onChange({ customerPhone: e.target.value })}
            className={`${field} ${fieldBorder}`}
            placeholder="07700 900000"
          />
        </div>

        <div className="sm:col-span-2">
          <label htmlFor="customer-email" className={label}>
            Email <span className="font-normal text-zinc-400">(for your receipt)</span>
          </label>
          <input
            id="customer-email"
            type="email"
            autoComplete="email"
            value={values.customerEmail}
            onChange={(e) => onChange({ customerEmail: e.target.value })}
            className={`${field} ${fieldBorder}`}
            placeholder="jane@example.com"
          />
        </div>

        {!isPickup && (
          <>
            <div className="sm:col-span-2">
              <label htmlFor="address-line1" className={label}>
                Address
              </label>
              <input
                id="address-line1"
                type="text"
                autoComplete="address-line1"
                value={values.addressLine1}
                onChange={(e) => onChange({ addressLine1: e.target.value })}
                className={`${field} ${fieldBorder}`}
                placeholder="12 Bell Street"
              />
              {values.addressAutoFilled && (
                <p className="mt-1 flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 size={11} aria-hidden="true" />
                  Filled from your postcode. Check the flat or house number.
                </p>
              )}
            </div>

            <div>
              <label htmlFor="city" className={label}>
                Town / City
              </label>
              <input
                id="city"
                type="text"
                autoComplete="address-level2"
                value={values.city}
                onChange={(e) => onChange({ city: e.target.value })}
                className={`${field} ${fieldBorder}`}
                placeholder="Reigate"
              />
            </div>

            <div>
              <label htmlFor="county" className={label}>
                County
              </label>
              <input
                id="county"
                type="text"
                autoComplete="address-level1"
                value={values.county}
                onChange={(e) => onChange({ county: e.target.value })}
                className={`${field} ${fieldBorder}`}
                placeholder="Surrey"
              />
            </div>
          </>
        )}

        <div className="sm:col-span-2">
          <label htmlFor="order-notes" className={label}>
            Notes for the kitchen <span className="font-normal text-zinc-400">(optional)</span>
          </label>
          <textarea
            id="order-notes"
            rows={2}
            value={values.customerNotes}
            onChange={(e) => onChange({ customerNotes: e.target.value })}
            className={`${field} resize-none py-2.5 ${fieldBorder}`}
            placeholder="Allergy info, doorbell, or anything we should know"
          />
        </div>

        {saveAddress && (
          <label
            htmlFor="save-address"
            className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-zinc-200 bg-zinc-50 px-3.5 py-3 dark:border-white/10 dark:bg-white/[0.03] sm:col-span-2"
          >
            <input
              id="save-address"
              type="checkbox"
              checked={saveAddress.checked}
              onChange={(e) => saveAddress.onChange(e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 rounded border-zinc-300 text-brand-red focus:ring-2 focus:ring-brand-red dark:border-white/20 dark:bg-black/30"
            />
            <span className="text-xs text-zinc-600 dark:text-zinc-300">
              Save this address to my account for next time
            </span>
          </label>
        )}
      </div>
    </section>
  )
}
