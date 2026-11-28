'use client'

import { useState } from 'react'
import { Card, Field, inputClass, textareaClass, useSaveState } from './shared'
import type { MarketingSettings, SeoOverride } from '@/lib/marketing-settings'

/** Routes that get an explicit override row. Others can still be added later. */
const ROUTES: Array<{ path: string; label: string; autoTitle: string }> = [
  { path: '/',       label: 'Home',       autoTitle: 'Chicken Time Reigate | Fried Chicken Delivery' },
  { path: '/order',  label: 'Menu',       autoTitle: 'Order Fried Chicken Online' },
  { path: '/deals',  label: 'Deals',      autoTitle: 'Deals & Bundles in Reigate' },
  { path: '/about',  label: 'About',      autoTitle: 'About Us' },
  { path: '/contact', label: 'Contact',   autoTitle: 'Contact & FAQ' },
  { path: '/allergens', label: 'Allergens', autoTitle: 'Allergen Information' },
]

/**
 * Per-route overrides.
 *
 * Every field is optional. The placeholder shows the auto-generated value, so
 * an admin can see exactly what Google will get if they leave the field blank.
 */
export function SeoTab({ initial }: { initial: MarketingSettings }) {
  const [overrides, setOverrides] = useState<Record<string, SeoOverride>>(initial.seo_overrides)
  const [ogImage, setOgImage] = useState(initial.default_og_image_url ?? '')
  const [extraDisallow, setExtraDisallow] = useState(initial.robots_extra_disallow.join('\n'))
  const overrideSave = useSaveState()
  const defaultSave = useSaveState()

  const setField = (path: string, key: keyof SeoOverride, value: string) => {
    setOverrides((all) => ({ ...all, [path]: { ...all[path], [key]: value } }))
  }

  const saveOverrides = () => overrideSave.run({ seo_overrides: overrides })

  const saveDefaults = () =>
    defaultSave.run({
      default_og_image_url: ogImage.trim() || null,
      robots_extra_disallow: extraDisallow.split('\n').map((s) => s.trim()).filter(Boolean),
    })

  return (
    <div className="space-y-5">
      <Card
        title="Page overrides"
        description="Leave a field blank to use the generated value shown as placeholder text."
        state={overrideSave.state}
        error={overrideSave.error}
      >
        <div className="space-y-5">
          {ROUTES.map((route) => {
            const value = overrides[route.path] ?? {}
            return (
              <div key={route.path} className="rounded-xl border border-zinc-800 bg-zinc-950 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-white">{route.label}</span>
                  <code className="text-xs text-zinc-500">{route.path}</code>
                </div>

                <Field label="Meta title">
                  <input
                    className={inputClass}
                    value={value.title ?? ''}
                    onChange={(e) => setField(route.path, 'title', e.target.value)}
                    placeholder={route.autoTitle}
                  />
                </Field>

                <Field label="Meta description">
                  <textarea
                    className={textareaClass}
                    rows={2}
                    value={value.description ?? ''}
                    onChange={(e) => setField(route.path, 'description', e.target.value)}
                    placeholder="Auto-generated from page and deal data"
                  />
                </Field>

                <Field label="Share image URL" hint="Absolute URL or a path under /public.">
                  <input
                    className={inputClass}
                    value={value.ogImage ?? ''}
                    onChange={(e) => setField(route.path, 'ogImage', e.target.value)}
                    placeholder="Falls back to the default share image"
                  />
                </Field>
              </div>
            )
          })}
        </div>

        <div className="flex justify-end">
          <button
            type="button"
            onClick={saveOverrides}
            disabled={overrideSave.state === 'saving'}
            className="min-h-[44px] rounded-xl bg-brand-red px-5 text-sm font-bold text-white hover:bg-brand-red/90 disabled:opacity-50"
          >
            Save overrides
          </button>
        </div>
      </Card>

      <Card
        title="Defaults and crawling"
        description="The share image used when a page has none, plus extra paths to keep out of search."
        state={defaultSave.state}
        error={defaultSave.error}
      >
        <Field label="Default share image" hint="Used for og:image when a page has no image of its own.">
          <input
            className={inputClass}
            value={ogImage}
            onChange={(e) => setOgImage(e.target.value)}
            placeholder="/og.jpg"
          />
        </Field>

        <Field
          label="Extra disallowed paths"
          hint="One path per line. Admin, kitchen, account, checkout and API are already blocked."
        >
          <textarea
            className={textareaClass}
            rows={4}
            value={extraDisallow}
            onChange={(e) => setExtraDisallow(e.target.value)}
            placeholder="/preview&#10;/draft"
          />
        </Field>

        <div className="flex justify-end">
          <button
            type="button"
            onClick={saveDefaults}
            disabled={defaultSave.state === 'saving'}
            className="min-h-[44px] rounded-xl bg-brand-red px-5 text-sm font-bold text-white hover:bg-brand-red/90 disabled:opacity-50"
          >
            Save defaults
          </button>
        </div>
      </Card>
    </div>
  )
}
