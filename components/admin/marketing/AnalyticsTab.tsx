'use client'

import { useState } from 'react'
import { Card, Field, inputClass, useSaveState } from './shared'
import type { MarketingSettings } from '@/lib/marketing-settings'
import { sanitizeGa4Id, sanitizeGtmId, sanitizePixelId } from '@/lib/seo/analytics'

/**
 * Optional analytics and search verification.
 *
 * All four fields are optional and blank by default. While every field is empty
 * the site loads no tracking script and shows no cookie banner, so nothing here
 * needs to be filled in for the site to be compliant.
 */
export function AnalyticsTab({ initial }: { initial: MarketingSettings }) {
  const [gsc, setGsc] = useState(initial.gsc_verification ?? '')
  const [ga4, setGa4] = useState(initial.ga4_measurement_id ?? '')
  const [gtm, setGtm] = useState(initial.gtm_container_id ?? '')
  const [pixel, setPixel] = useState(initial.meta_pixel_id ?? '')
  const save = useSaveState()

  const live = Boolean(sanitizeGa4Id(ga4) || sanitizeGtmId(gtm) || sanitizePixelId(pixel))

  const onSave = () =>
    save.run({
      gsc_verification:   gsc.trim() || null,
      ga4_measurement_id: ga4.trim() || null,
      gtm_container_id:   gtm.trim() || null,
      meta_pixel_id:      pixel.trim() || null,
    })

  return (
    <div className="space-y-5">
      <Card
        title="Analytics status"
        description="Tracking only loads for visitors who accept the cookie banner."
      >
        <div
          className={`flex items-center gap-3 rounded-xl border p-4 ${
            live ? 'border-emerald-800/60 bg-emerald-950/30' : 'border-zinc-800 bg-zinc-950'
          }`}
        >
          <span
            aria-hidden="true"
            className={`h-2.5 w-2.5 rounded-full ${live ? 'bg-emerald-400' : 'bg-zinc-600'}`}
          />
          <div>
            <p className={`text-sm font-bold ${live ? 'text-emerald-400' : 'text-zinc-400'}`}>
              {live ? 'Tracking enabled' : 'Off, no scripts load'}
            </p>
            <p className="text-xs text-zinc-500 mt-0.5">
              {live
                ? 'The cookie banner is shown and scripts load after a visitor accepts.'
                : 'No tracking ID is set, so nothing is injected and no banner appears.'}
            </p>
          </div>
        </div>
      </Card>

      <Card
        title="Search and measurement"
        description="Optional. Leave blank to disable."
        state={save.state}
        error={save.error}
      >
        <Field
          label="Google Search Console verification"
          hint="The content value from the HTML tag method. Value only, not the whole tag."
        >
          <input className={inputClass} value={gsc} onChange={(e) => setGsc(e.target.value)} placeholder="a1b2c3d4e5f6..." />
        </Field>

        <Field label="GA4 Measurement ID" hint="Format G-XXXXXXXXXX.">
          <input className={inputClass} value={ga4} onChange={(e) => setGa4(e.target.value)} placeholder="G-XXXXXXXXXX" />
        </Field>

        <Field label="Google Tag Manager" hint="Format GTM-XXXXXX. Optional, for future use.">
          <input className={inputClass} value={gtm} onChange={(e) => setGtm(e.target.value)} placeholder="GTM-XXXXXX" />
        </Field>

        <Field label="Meta Pixel ID" hint="Digits only. Optional, for future use.">
          <input className={inputClass} value={pixel} onChange={(e) => setPixel(e.target.value)} placeholder="123456789012345" />
        </Field>

        <div className="flex justify-end">
          <button
            type="button"
            onClick={onSave}
            disabled={save.state === 'saving'}
            className="min-h-[44px] rounded-xl bg-brand-red px-5 text-sm font-bold text-white hover:bg-brand-red/90 disabled:opacity-50"
          >
            Save analytics
          </button>
        </div>
      </Card>
    </div>
  )
}
