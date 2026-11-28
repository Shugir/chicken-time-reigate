'use client'

import { useState } from 'react'
import Link from 'next/link'
import { ArrowUp, ArrowDown, Plus, Trash2, ExternalLink } from 'lucide-react'
import { Card, Field, inputClass, textareaClass, useSaveState } from './shared'
import { DAYS, type BusinessHours } from '@/lib/store-status'
import type { FaqItem, MarketingSettings } from '@/lib/marketing-settings'

const DAY_LABELS: Record<string, string> = {
  monday: 'Mon', tuesday: 'Tue', wednesday: 'Wed', thursday: 'Thu',
  friday: 'Fri', saturday: 'Sat', sunday: 'Sun',
}

/**
 * Business identity plus the FAQ.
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
  const faqState = useSaveState()

  const [form, setForm] = useState({
    legal_name:      initial.legal_name ?? '',
    street_address:  initial.street_address ?? '',
    address_locality: initial.address_locality ?? 'Reigate',
    address_region:  initial.address_region ?? 'Surrey',
    postal_code:     initial.postal_code ?? '',
    phone:           initial.phone ?? '',
    email:           initial.email ?? '',
    price_range:     initial.price_range ?? '££',
    serves_cuisine:  initial.serves_cuisine.join(', '),
    menu_path:       initial.menu_path ?? '/order',
  })
  const [faq, setFaq] = useState<FaqItem[]>(initial.faq)
  const [saved, setSaved] = useState<MarketingSettings>(initial)

  const set = (key: keyof typeof form) => (value: string) =>
    setForm((f) => ({ ...f, [key]: value }))

  const saveIdentity = async () => {
    const next = await identity.run({
      ...form,
      serves_cuisine: form.serves_cuisine.split(',').map((s) => s.trim()).filter(Boolean),
    })
    if (next) setSaved(next)
  }

  const saveFaq = async () => {
    const cleaned = faq.filter((f) => f.question.trim() && f.answer.trim())
    const next = await faqState.run({ faq: cleaned })
    if (next) {
      setSaved(next)
      setFaq(next.faq)
    }
  }

  const moveFaq = (index: number, delta: number) => {
    const target = index + delta
    if (target < 0 || target >= faq.length) return
    setFaq((list) => {
      const copy = [...list]
      const [item] = copy.splice(index, 1)
      copy.splice(target, 0, item)
      return copy
    })
  }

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
          <Field label="Price range" hint="e.g. £, ££, £££">
            <input className={inputClass} value={form.price_range} onChange={(e) => set('price_range')(e.target.value)} placeholder="££" />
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
          <Field label="Cuisines" hint="Comma separated. Used for servesCuisine in structured data.">
            <textarea
              className={textareaClass}
              rows={2}
              value={form.serves_cuisine}
              onChange={(e) => set('serves_cuisine')(e.target.value)}
              placeholder="Fried Chicken, Burgers, Fast Food"
            />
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

      <Card
        title="FAQ"
        description="Shown on the Contact page and published as FAQPage structured data. Both disappear when the list is empty."
        state={faqState.state}
        error={faqState.error}
      >
        {faq.length === 0 && (
          <p className="text-sm text-zinc-500">
            No questions yet. Add delivery areas, allergen guidance, opening hours or how to order.
          </p>
        )}

        <ul className="space-y-3">
          {faq.map((item, i) => (
            <li key={i} className="rounded-xl border border-zinc-800 bg-zinc-950 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-zinc-500">Q{i + 1}</span>
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => moveFaq(i, -1)}
                    disabled={i === 0}
                    aria-label="Move question up"
                    className="min-h-[44px] min-w-[44px] rounded-lg text-zinc-500 hover:text-white hover:bg-zinc-800 disabled:opacity-30"
                  >
                    <ArrowUp className="w-4 h-4 mx-auto" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => moveFaq(i, 1)}
                    disabled={i === faq.length - 1}
                    aria-label="Move question down"
                    className="min-h-[44px] min-w-[44px] rounded-lg text-zinc-500 hover:text-white hover:bg-zinc-800 disabled:opacity-30"
                  >
                    <ArrowDown className="w-4 h-4 mx-auto" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setFaq((list) => list.filter((_, idx) => idx !== i))}
                    aria-label="Remove question"
                    className="min-h-[44px] min-w-[44px] rounded-lg text-red-400 hover:text-red-300 hover:bg-red-950/40"
                  >
                    <Trash2 className="w-4 h-4 mx-auto" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <Field label="Question">
                <input
                  className={inputClass}
                  value={item.question}
                  onChange={(e) =>
                    setFaq((list) => list.map((f, idx) => (idx === i ? { ...f, question: e.target.value } : f)))
                  }
                  placeholder="Do you deliver to my area?"
                />
              </Field>
              <Field label="Answer">
                <textarea
                  className={textareaClass}
                  rows={3}
                  value={item.answer}
                  onChange={(e) =>
                    setFaq((list) => list.map((f, idx) => (idx === i ? { ...f, answer: e.target.value } : f)))
                  }
                  placeholder="Yes, we deliver within 3 miles of Reigate High Street."
                />
              </Field>
            </li>
          ))}
        </ul>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setFaq((list) => [...list, { question: '', answer: '' }])}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-zinc-700 px-4 text-sm font-semibold text-zinc-300 hover:border-zinc-500 hover:text-white"
          >
            <Plus className="w-4 h-4" aria-hidden="true" /> Add question
          </button>
          <button
            type="button"
            onClick={saveFaq}
            disabled={faqState.state === 'saving'}
            className="min-h-[44px] rounded-xl bg-brand-red px-5 text-sm font-bold text-white hover:bg-brand-red/90 disabled:opacity-50"
          >
            Save FAQ
          </button>
        </div>

        {saved.faq.length >= 0 && (
          <p className="text-xs text-zinc-500">
            {saved.faq.length} question{saved.faq.length === 1 ? '' : 's'} published.
          </p>
        )}
      </Card>
    </div>
  )
}
