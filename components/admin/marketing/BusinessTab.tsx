'use client'

import { useState } from 'react'
import Link from 'next/link'
import { ExternalLink } from 'lucide-react'
import { Card, Field, inputClass, useSaveState } from './shared'
import { DAYS, type BusinessHours } from '@/lib/store-status'
import type { MarketingSettings } from '@/lib/marketing-settings'

const DAY_LABELS: Record<string, string> = {
  monday: 'Mon', tuesday: 'Tue', wednesday: 'Wed', thursday: 'Thu',
  friday: 'Fri', saturday: 'Sat', sunday: 'Sun',
}

/**
 * Business identity (name, address, contact) and the read-only hours.
 *
 * Price range and cuisines moved to Search & AI → Local business & GEO profile,
 * and the FAQ to the AEO FAQ manager there, so each field has one editor.
 *
 * Opening hours are deliberately NOT editable here: store_settings owns them and
 * the Restaurant JSON-LD reads them from there. The hours card shows the current
 * values read-only and links to the page that edits them, so there is exactly one
 * place to change them.
 */
export function BusinessTab({
  initial,
  storeHours,
  storeAddress,
  storePhone,
  storeEmail,
}: {
  initial: MarketingSettings
  storeHours: BusinessHours | null
  storeAddress: string | null
  storePhone: string | null
  storeEmail: string | null
}) {
  const identity = useSaveState()

  const [form, setForm] = useState({
    legal_name:      initial.legal_name ?? '',
    street_address:  initial.street_address ?? '',
    address_locality: initial.address_locality ?? 'Reigate',
    address_region:  initial.address_region ?? 'Surrey',
    postal_code:     initial.postal_code ?? '',
    phone:           initial.phone ?? '',
    email:           initial.email ?? '',
    menu_path:       initial.menu_path ?? '/order',
  })

  const set = (key: keyof typeof form) => (value: string) =>
    setForm((f) => ({ ...f, [key]: value }))

  const saveIdentity = () => identity.run(form)

  const hoursRows = storeHours
    ? DAYS.filter((d) => storeHours[d]?.enabled).map((d) => ({
        label: DAY_LABELS[d] ?? d,
        time: `${storeHours[d].open} – ${storeHours[d].close}`,
      }))
    : []

  return (
    <div className="space-y-5">
      <Card
        title="Business identity"
        description="Feeds the Restaurant structured data that Google reads for local search. Anything left blank falls back to Store Settings."
        state={identity.state}
        error={identity.error}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Trading name" hint="Optional. Shown as legalName in structured data.">
            <input className={inputClass} value={form.legal_name} onChange={(e) => set('legal_name')(e.target.value)} placeholder="Chicken Time Reigate Ltd" />
          </Field>
          <Field label="Street address">
            <input className={inputClass} value={form.street_address} onChange={(e) => set('street_address')(e.target.value)} placeholder={storeAddress ?? 'High Street'} />
          </Field>
          <Field label="Postcode">
            <input className={inputClass} value={form.postal_code} onChange={(e) => set('postal_code')(e.target.value)} placeholder="RH2 9AZ" />
          </Field>
          <Field label="Town / city">
            <input className={inputClass} value={form.address_locality} onChange={(e) => set('address_locality')(e.target.value)} />
          </Field>
          <Field label="County">
            <input className={inputClass} value={form.address_region} onChange={(e) => set('address_region')(e.target.value)} />
          </Field>
          <Field label="Phone" hint={storePhone ? `Store Settings currently has ${storePhone}` : undefined}>
            <input className={inputClass} value={form.phone} onChange={(e) => set('phone')(e.target.value)} placeholder={storePhone ?? '01737 000000'} />
          </Field>
          <Field label="Email" hint={storeEmail ? `Store Settings currently has ${storeEmail}` : undefined}>
            <input className={inputClass} value={form.email} onChange={(e) => set('email')(e.target.value)} placeholder={storeEmail ?? 'hello@example.co.uk'} />
          </Field>
          <Field label="Menu page" hint="Path used for hasMenu in structured data.">
            <input className={inputClass} value={form.menu_path} onChange={(e) => set('menu_path')(e.target.value)} placeholder="/order" />
          </Field>
        </div>

        <div className="flex justify-end">
          <button
            type="button"
            onClick={saveIdentity}
            disabled={identity.state === 'saving'}
            className="min-h-[44px] rounded-xl bg-brand-red px-5 text-sm font-bold text-white hover:bg-brand-red/90 disabled:opacity-50"
          >
            Save business info
          </button>
        </div>
      </Card>

      <Card
        title="Opening hours"
        description="Read-only here. Hours live in Store Settings and are used by the storefront, the open/closed check and structured data."
      >
        {hoursRows.length > 0 ? (
          <ul className="divide-y divide-zinc-800">
            {hoursRows.map((row) => (
              <li key={row.label} className="flex justify-between gap-4 py-2 text-sm">
                <span className="text-zinc-400">{row.label}</span>
                <span className="font-semibold tabular-nums text-zinc-200">{row.time}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-zinc-500">
            No opening hours are set, so structured data omits them.
          </p>
        )}
        <Link
          href="/admin/settings"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-red hover:underline"
        >
          Edit hours in Store Settings <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
        </Link>
      </Card>

    </div>
  )
}
