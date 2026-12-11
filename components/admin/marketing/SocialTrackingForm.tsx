'use client'

import { useEffect, useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { AlertTriangle, BarChart3, ExternalLink, MessageCircle, Share2, Users } from 'lucide-react'
import {
  GA4_ID_PATTERN, GTM_ID_PATTERN, PIXEL_ID_PATTERN, SOCIAL_PLATFORMS, TIKTOK_PIXEL_ID_PATTERN,
  validateSocialUrl, type MarketingSettings, type SocialPlatform,
} from '@/lib/marketing-settings'
import {
  buildMarketingPatch, draftFromSettings, extractGscToken, formatWhatsAppPreview, sharePreview, validateDraft,
  type DraftErrors, type SocialTrackingDraft, type TextKey,
} from '@/lib/marketing/admin-form'
import { buildWhatsAppLink } from '@/lib/marketing/campaign'
import type { DealOption } from '@/lib/marketing-settings-server'
import { ControlRow, Field, SaveBar, Section, StatusBadge, Switch, inputClass } from '@/components/admin/settings/settings-ui'
import { patchMarketing } from './shared'
import { PromoLinkCard, secondaryButton } from './PromoLinkCard'
import { AiSocialPostCard } from './AiSocialPostCard'
import type { MenuItemOption } from '@/lib/ai/marketing-context-server'

const SECTIONS = [
  { id: 'social',   label: 'Social profiles' },
  { id: 'whatsapp', label: 'WhatsApp' },
  { id: 'pixels',   label: 'Pixels & analytics' },
  { id: 'share',    label: 'Share preview' },
  { id: 'promo',    label: 'Promo link & QR' },
] as const

const SOCIAL_BADGES: Record<SocialPlatform, { short: string; on: string; placeholder: string }> = {
  facebook:  { short: 'f',  on: 'bg-[#1877F2] text-white',             placeholder: 'https://www.facebook.com/yourpage' },
  instagram: { short: 'IG', on: 'bg-[#E1306C] text-white',             placeholder: 'https://www.instagram.com/yourhandle' },
  tiktok:    { short: 'TT', on: 'bg-black text-white ring-1 ring-white/30', placeholder: 'https://www.tiktok.com/@yourhandle' },
  x:         { short: 'X',  on: 'bg-black text-white ring-1 ring-white/30', placeholder: 'https://x.com/yourhandle' },
  youtube:   { short: 'YT', on: 'bg-[#FF0000] text-white',             placeholder: 'https://www.youtube.com/@yourchannel' },
}

const SOCIALS = Object.entries(SOCIAL_PLATFORMS) as [SocialPlatform, (typeof SOCIAL_PLATFORMS)[SocialPlatform]][]

const SHARE_DOMAIN = 'newchickentime.com'

/** Within this many characters of the limit, screen readers hear the count. */
const COUNTER_ANNOUNCE_FROM = 20

/**
 * Live character count, turning red past the API limit. Only the last stretch
 * before the limit is announced, so screen readers are not told every keystroke.
 */
export function Counter({ value, max }: { value: string; max: number }) {
  const remaining = max - value.length
  const over = remaining < 0
  const announcement = remaining > COUNTER_ANNOUNCE_FROM ? ''
    : over ? `${-remaining} characters over the limit` : `${remaining} characters left`
  return (
    <span className={`text-xs tabular-nums ${over ? 'text-red-400 font-semibold' : 'text-zinc-500'}`}>
      <span aria-hidden="true">{value.length}/{max}</span>
      <span className="sr-only" aria-live="polite">{announcement}</span>
    </span>
  )
}

export function SocialTrackingForm({ initial, deals, menuItems = [], aiEnabled = false }: {
  initial: MarketingSettings; deals: DealOption[]; menuItems?: MenuItemOption[]; aiEnabled?: boolean
}) {
  const [settings, setSettings] = useState(initial)
  const [draft, setDraft] = useState<SocialTrackingDraft>(() => draftFromSettings(initial))
  const [errors, setErrors] = useState<DraftErrors>({})
  const [serverError, setServerError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [justSaved, setJustSaved] = useState(false)
  // Social links left (blurred) since their last edit: only these show live errors.
  const [blurred, setBlurred] = useState<ReadonlySet<TextKey>>(() => new Set())

  const patch = useMemo(() => buildMarketingPatch(settings, draft), [settings, draft])
  const changed = Object.keys(patch).length
  const dirty = changed > 0

  // Leaving with unsaved edits loses them, so ask first (same as Store Settings).
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  function edit<K extends keyof SocialTrackingDraft>(key: K, value: SocialTrackingDraft[K]) {
    setDraft((d) => ({ ...d, [key]: value }))
    setErrors((e) => (key in e ? { ...e, [key]: undefined } : e))
    setBlurred((b) => {
      if (!b.has(key as TextKey)) return b
      const next = new Set(b)
      next.delete(key as TextKey)
      return next
    })
    setServerError(null)
    setJustSaved(false)
  }

  async function save() {
    if (saving) return
    const found = validateDraft(draft)
    setErrors(found)
    if (Object.values(found).some(Boolean)) {
      toast.error('Fix the highlighted fields before saving')
      return
    }
    setSaving(true)
    const body = buildMarketingPatch(settings, draft)
    try {
      const updated = await patchMarketing(body)
      setSettings(updated)
      setDraft(draftFromSettings(updated))
      setServerError(null)
      setJustSaved(true)
      setTimeout(() => setJustSaved(false), 2500)
      toast.success('Marketing settings saved')
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Save failed'
      // The API reports one message; pin it to the field when only one was sent.
      const keys = Object.keys(body) as TextKey[]
      if (keys.length === 1) setErrors({ [keys[0]]: message })
      setServerError(message)
      toast.error(message)
    } finally {
      setSaving(false)
    }
  }

  function discard() {
    setDraft(draftFromSettings(settings))
    setErrors({})
    setServerError(null)
  }

  /** Common props for a text input bound to a draft key. */
  const bind = (key: TextKey, hasHint = false) => ({
    id: key,
    value: draft[key],
    'aria-invalid': errors[key] ? true : undefined,
    'aria-describedby': errors[key] ? `${key}-error` : hasHint ? `${key}-hint` : undefined,
  })

  const waPreview = formatWhatsAppPreview(draft.whatsapp_number)
  const waLink = buildWhatsAppLink(draft.whatsapp_number, draft.whatsapp_message)
  const tracking = GA4_ID_PATTERN.test(draft.ga4_measurement_id.trim())
    || PIXEL_ID_PATTERN.test(draft.meta_pixel_id.trim())
    || TIKTOK_PIXEL_ID_PATTERN.test(draft.tiktok_pixel_id.trim())
    || GTM_ID_PATTERN.test(draft.gtm_container_id.trim())
  const preview = sharePreview(draft)
  // Social links validate before saving, but the error only shows once the field
  // is left, so the alert is not re-announced on every keystroke.
  const liveErrors = useMemo(() => validateDraft(draft), [draft])
  const showBar = dirty || saving || justSaved

  const textField = (key: TextKey, label: string, hint: string, placeholder: string) => (
    <Field id={key} label={label} hint={hint} error={errors[key]}>
      <input {...bind(key, true)} className={inputClass} placeholder={placeholder} autoComplete="off" spellCheck={false}
        onChange={(e) => edit(key, e.target.value)} />
    </Field>
  )

  return (
    <div className="min-w-0">
      <header className="px-4 sm:px-6 lg:px-8 pt-6 pb-4 border-b border-zinc-800 bg-zinc-900/40">
        <div className="mx-auto max-w-5xl">
          <h1 className="text-xl sm:text-2xl font-bold text-white">Social &amp; Tracking</h1>
          <p className="text-sm text-zinc-400 mt-1">Profiles, WhatsApp chat, ad pixels and share previews. Changes save from the bar at the bottom.</p>
        </div>
      </header>

      <nav aria-label="Social and tracking sections" className="sticky top-14 lg:top-0 z-20 bg-zinc-950/95 backdrop-blur border-b border-zinc-800">
        <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
          <ul className="flex gap-1 overflow-x-auto py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {SECTIONS.map((s) => (
              <li key={s.id} className="shrink-0">
                <a href={`#${s.id}`} className="inline-flex min-h-10 items-center px-3 rounded-lg text-sm font-semibold text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-red">
                  {s.label}
                </a>
              </li>
            ))}
          </ul>
        </div>
      </nav>

      <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 py-6 pb-36 space-y-6">
        {serverError && (
          <div role="alert" className="flex items-start gap-3 rounded-xl border border-red-800/60 bg-red-950/30 p-4 text-sm text-red-200">
            <AlertTriangle className="w-5 h-5 shrink-0 text-red-400" aria-hidden="true" />
            <p className="min-w-0 break-words">Not saved: {serverError}</p>
          </div>
        )}

        {/* ── Social profiles ── */}
        <Section id="social" icon={Users} title="Social media profiles"
          description="Blank profiles are hidden on the website. Saved links are also listed in the site’s search-engine business data.">
          {SOCIALS.map(([platform, { label, column }]) => {
            const valid = validateSocialUrl(platform, draft[column]) !== null
            const error = errors[column] ?? (blurred.has(column) ? liveErrors[column] : undefined)
            const badge = SOCIAL_BADGES[platform]
            return (
              <Field key={column} id={column} label={label} error={error}>
                <div className="flex items-center gap-3">
                  <span aria-hidden="true" title={valid ? `${label} link looks good` : undefined}
                    className={`w-11 h-11 shrink-0 rounded-xl flex items-center justify-center text-sm font-black transition-colors ${valid ? badge.on : 'bg-zinc-800 text-zinc-500'}`}>
                    {badge.short}
                  </span>
                  <input {...bind(column)} aria-invalid={error ? true : undefined} aria-describedby={error ? `${column}-error` : undefined} type="url" inputMode="url" className={`${inputClass} min-w-0 flex-1`}
                    placeholder={badge.placeholder} autoComplete="off" spellCheck={false}
                    onChange={(e) => edit(column, e.target.value)}
                    onBlur={() => setBlurred((b) => (b.has(column) ? b : new Set(b).add(column)))} />
                </div>
              </Field>
            )
          })}
        </Section>

        {/* ── WhatsApp ── */}
        <Section id="whatsapp" icon={MessageCircle} title="WhatsApp click-to-chat"
          description="Lets customers message you from the website using an official wa.me link.">
          <ControlRow id="wa-enabled" title="WhatsApp chat"
            badge={draft.whatsapp_enabled ? <StatusBadge tone="good">On</StatusBadge> : <StatusBadge tone="neutral">Off</StatusBadge>}
            description="Shows a WhatsApp chat link on the website.">
            <Switch checked={draft.whatsapp_enabled} labelledBy="wa-enabled" onChange={() => edit('whatsapp_enabled', !draft.whatsapp_enabled)} />
          </ControlRow>

          <Field id="whatsapp_number" label="WhatsApp number" error={errors.whatsapp_number}
            hint={waPreview ? `Customers will message ${waPreview}` : 'UK numbers like 07… are converted to +44 automatically.'}>
            <input {...bind('whatsapp_number', true)} type="tel" inputMode="tel" autoComplete="off" className={`${inputClass} tabular-nums`}
              placeholder="07123 456789" onChange={(e) => edit('whatsapp_number', e.target.value)} />
          </Field>

          <Field id="whatsapp_message" label="Greeting message" error={errors.whatsapp_message}
            hint="Pre-filled in the customer’s chat. They can edit it before sending."
            counter={<Counter value={draft.whatsapp_message} max={500} />}>
            <textarea {...bind('whatsapp_message', true)} rows={3} className={`${inputClass} resize-y`}
              placeholder="Hi Chicken Time, I'd like to ask about…" onChange={(e) => edit('whatsapp_message', e.target.value)} />
          </Field>

          <ControlRow id="wa-floating" title="Floating chat button"
            badge={draft.whatsapp_show_floating ? <StatusBadge tone="good">Shown</StatusBadge> : <StatusBadge tone="neutral">Hidden</StatusBadge>}
            description="A small WhatsApp button in the corner of the website while chat is on.">
            <Switch checked={draft.whatsapp_show_floating} labelledBy="wa-floating" onChange={() => edit('whatsapp_show_floating', !draft.whatsapp_show_floating)} />
          </ControlRow>

          <div>
            <button type="button" className={`${secondaryButton} w-full sm:w-auto`} disabled={!waLink}
              onClick={() => waLink && window.open(waLink, '_blank', 'noopener,noreferrer')}>
              <ExternalLink className="w-4 h-4" aria-hidden="true" /> Test WhatsApp link
            </button>
            {!waLink && <p className="mt-1.5 text-xs text-zinc-500">Enter a valid number to test the link.</p>}
          </div>
        </Section>

        {/* ── Pixels ── */}
        <Section id="pixels" icon={BarChart3} title="Ad pixels & analytics"
          description="Optional. Leave blank to switch a tag off."
          action={tracking ? <StatusBadge tone="good">Tracking on</StatusBadge> : <StatusBadge tone="neutral">Off</StatusBadge>}>
          <p className="rounded-xl border border-zinc-800 bg-zinc-950/40 p-4 text-sm text-zinc-400">
            Scripts only load after a visitor accepts cookies. With every ID blank, no script loads and no cookie banner is shown.
          </p>
          <div className="grid gap-5 sm:grid-cols-2">
            {textField('ga4_measurement_id', 'Google Analytics 4 ID', 'Format G-XXXXXXXXXX.', 'G-XXXXXXXXXX')}
            {textField('meta_pixel_id', 'Meta pixel ID', 'Covers Facebook and Instagram ads. Digits only.', '123456789012345')}
            {textField('tiktok_pixel_id', 'TikTok pixel ID', 'From TikTok Events Manager, capital letters and digits.', 'C1A2B3C4D5E6F7G8H9I0')}
            {textField('gtm_container_id', 'Google Tag Manager ID', 'Format GTM-XXXXXX.', 'GTM-XXXXXX')}
          </div>
          <Field id="gsc_verification" label="Google Search Console verification" error={errors.gsc_verification}
            hint="Paste the token or the whole <meta> tag from the HTML tag method; only the token is kept.">
            <input {...bind('gsc_verification', true)} className={inputClass} autoComplete="off" spellCheck={false}
              placeholder='<meta name="google-site-verification" content="…">'
              onChange={(e) => edit('gsc_verification', extractGscToken(e.target.value))} />
          </Field>
        </Section>

        {/* ── Share preview ── */}
        <Section id="share" icon={Share2} title="Social share preview"
          description="How a link to the home page, or any page without its own title and description, looks when shared on Facebook, WhatsApp or X. Blank fields use the site defaults.">
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="space-y-5 min-w-0">
              <Field id="og_title" label="Share title" error={errors.og_title} hint="Defaults to Chicken Time Reigate."
                counter={<Counter value={draft.og_title} max={90} />}>
                <input {...bind('og_title', true)} className={inputClass} placeholder="Chicken Time Reigate"
                  onChange={(e) => edit('og_title', e.target.value)} />
              </Field>
              <Field id="og_description" label="Share description" error={errors.og_description}
                hint="One or two sentences." counter={<Counter value={draft.og_description} max={200} />}>
                <textarea {...bind('og_description', true)} rows={3} className={`${inputClass} resize-y`}
                  placeholder="Fresh, crispy chicken delivered fast in Reigate."
                  onChange={(e) => edit('og_description', e.target.value)} />
              </Field>
              {textField('default_og_image_url', 'Share image URL', 'https:// link or a site path such as /og.png. 1200×630 works best.', 'https://…/share.jpg')}
            </div>

            <figure aria-label="Share preview" className="min-w-0 self-start overflow-hidden rounded-xl border border-zinc-700 bg-zinc-950">
              {preview.image ? (
                // eslint-disable-next-line @next/next/no-img-element -- arbitrary admin-supplied host, next/image would need it allow-listed
                <img src={preview.image} alt="" className="block aspect-[1.91/1] w-full object-cover bg-zinc-800" />
              ) : (
                <div className="aspect-[1.91/1] flex items-center justify-center bg-zinc-800 text-xs text-zinc-500 px-4 text-center">
                  No share image set
                </div>
              )}
              <figcaption className="p-3 space-y-0.5 min-w-0 border-t border-zinc-800">
                <p className="text-[11px] uppercase tracking-wide text-zinc-500">{SHARE_DOMAIN}</p>
                <p className="text-sm font-semibold text-white line-clamp-2 break-words">{preview.title}</p>
                <p className="text-xs text-zinc-400 line-clamp-2 break-words">{preview.description}</p>
              </figcaption>
            </figure>
          </div>
        </Section>

        <PromoLinkCard deals={deals} />
        <AiSocialPostCard deals={deals} menuItems={menuItems} aiEnabled={aiEnabled} />
      </div>

      {showBar && (
        <SaveBar changed={changed} saving={saving} justSaved={justSaved} onSave={save} onDiscard={discard} />
      )}
    </div>
  )
}
