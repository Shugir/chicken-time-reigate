'use client'

import { useEffect, useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { AlertTriangle, Bot, ExternalLink, MapPin, Search } from 'lucide-react'
import { splitList, type MarketingSettings } from '@/lib/marketing-settings'
import {
  DESCRIPTION_RANGE, TITLE_RANGE, buildSeoPatch, lengthTone, seoDraftFromSettings,
  type LengthTone, type SeoBoolKey, type SeoDraft, type SeoTextKey,
} from '@/lib/marketing/seo-form'
import { AI_SEARCH_BOTS, AI_TRAINING_BOTS } from '@/lib/seo/robots'
import { ControlRow, Field, SaveBar, Section, StatusBadge, Switch, inputClass } from '@/components/admin/settings/settings-ui'
import { patchMarketing } from './shared'
import { AiDraftButton, AiOffNote } from './ai-ui'

const SNIPPET_DOMAIN = 'newchickentime.com'

/** The three pages with editable copy; fallbacks match what the pages emit when blank. */
const PAGES = [
  { id: 'home',  label: 'Home',        path: '/',      title: 'seo_home_title',  description: 'seo_home_description',
    fallbackTitle: 'New Chicken Time | Fried Chicken Delivery in Reigate',
    fallbackDescription: 'Fresh, crispy chicken delivered fast in Reigate. Order burgers, wings, sides and drinks online for delivery or collection.' },
  { id: 'deals', label: 'Deals',       path: '/deals', title: 'seo_deals_title', description: 'seo_deals_description',
    fallbackTitle: 'Deals & Bundles in Reigate',
    fallbackDescription: 'Meal deals, family buckets and bundles from New Chicken Time. Order online for delivery or collection.' },
  { id: 'menu',  label: 'Order / Menu', path: '/order', title: 'seo_menu_title',  description: 'seo_menu_description',
    fallbackTitle: 'Order Fried Chicken Online',
    fallbackDescription: 'Browse the full New Chicken Time menu: fried chicken, burgers, wings, wraps, sides and drinks. Order online for delivery or collection.' },
] as const

const TONE_TEXT: Record<LengthTone, string> = {
  empty: 'text-zinc-500', short: 'text-amber-300', good: 'text-emerald-300', long: 'text-red-300',
}
const TONE_HINT: Record<LengthTone, string> = {
  empty: 'using default', short: 'a little short', good: 'ideal length', long: 'may be cut off',
}

function LengthCounter({ value, range }: { value: string; range: readonly [number, number] }) {
  const tone = lengthTone(value.trim().length, range)
  return (
    <span className={`text-xs tabular-nums ${TONE_TEXT[tone]}`}>
      {value.trim().length} / {range[0]}–{range[1]} · {TONE_HINT[tone]}
    </span>
  )
}

/** Approximates how Google lays out a result: domain breadcrumb, blue title, grey snippet. */
function SnippetPreview({ path, title, description }: { path: string; title: string; description: string }) {
  const crumb = path === '/' ? SNIPPET_DOMAIN : `${SNIPPET_DOMAIN} › ${path.slice(1)}`
  return (
    <figure aria-label="Google search result preview" className="rounded-xl bg-white p-4 text-left">
      <p className="text-xs text-[#202124] truncate">{crumb}</p>
      <p className="mt-1 text-lg leading-snug text-[#1a0dab] line-clamp-1 break-words">{title}</p>
      <p className="mt-1 text-sm leading-snug text-[#4d5156] line-clamp-2 break-words">{description}</p>
    </figure>
  )
}

const QUICK_LINKS = [
  { href: '/robots.txt', label: 'robots.txt' },
  { href: '/sitemap.xml', label: 'sitemap.xml' },
  { href: '/llms.txt', label: 'llms.txt' },
]

const secondaryLink =
  'inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-zinc-700 px-3.5 text-sm font-semibold text-zinc-200 hover:bg-zinc-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-red'

export function SeoGeoForm({ initial, aiEnabled = false }: { initial: MarketingSettings; aiEnabled?: boolean }) {
  const [settings, setSettings] = useState(initial)
  const [draft, setDraft] = useState<SeoDraft>(() => seoDraftFromSettings(initial))
  const [saving, setSaving] = useState(false)
  const [justSaved, setJustSaved] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)
  const [llmsPreview, setLlmsPreview] = useState<{ state: 'idle' | 'loading' | 'ready' | 'off' | 'error'; text: string }>({ state: 'idle', text: '' })

  const patch = useMemo(() => buildSeoPatch(settings, draft), [settings, draft])
  const changed = Object.keys(patch).length

  useEffect(() => {
    if (changed === 0) return
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [changed])

  const setText = (key: SeoTextKey | 'serves_cuisine', value: string) => setDraft((d) => ({ ...d, [key]: value }))
  const toggle = (key: SeoBoolKey) => setDraft((d) => ({ ...d, [key]: !d[key] }))

  const save = async () => {
    setSaving(true)
    setServerError(null)
    try {
      const next = await patchMarketing(patch)
      setSettings(next)
      setDraft(seoDraftFromSettings(next))
      setJustSaved(true)
      setTimeout(() => setJustSaved(false), 2500)
      setLlmsPreview({ state: 'idle', text: '' })
      toast.success('SEO settings saved')
    } catch (e) {
      setServerError(e instanceof Error ? e.message : 'Save failed')
    } finally {
      setSaving(false)
    }
  }

  const loadLlms = async () => {
    setLlmsPreview({ state: 'loading', text: '' })
    try {
      const res = await fetch('/llms.txt', { cache: 'no-store' })
      if (res.status === 404) return setLlmsPreview({ state: 'off', text: '' })
      if (!res.ok) throw new Error()
      setLlmsPreview({ state: 'ready', text: await res.text() })
    } catch {
      setLlmsPreview({ state: 'error', text: '' })
    }
  }

  const cuisines = splitList(draft.serves_cuisine)
  const areas = splitList(draft.service_areas)

  return (
    <div className="space-y-6">
      {!aiEnabled && <AiOffNote />}
      {serverError && (
        <div role="alert" className="flex items-start gap-3 rounded-xl border border-red-800/60 bg-red-950/30 p-4 text-sm text-red-200">
          <AlertTriangle className="w-5 h-5 shrink-0 text-red-400" aria-hidden="true" />
          <p className="min-w-0 break-words">Not saved: {serverError}</p>
        </div>
      )}

      {/* ── SEO meta tags ── */}
      <Section id="meta" icon={Search} title="SEO meta tags"
        description="The title and description Google shows for each page. Leave a field blank to use the default shown in the preview."
        action={<AiDraftButton mode="meta" enabled={aiEnabled} onDraft={({ pages }) => setDraft((d) => {
          const next = { ...d }
          for (const page of PAGES) {
            if (pages[page.id].title) next[page.title] = pages[page.id].title
            if (pages[page.id].description) next[page.description] = pages[page.id].description
          }
          return next
        })} />}>
        {PAGES.map((page) => {
          const title = draft[page.title]
          const description = draft[page.description]
          return (
            <fieldset key={page.id} className="rounded-xl border border-zinc-800 bg-zinc-950/40 p-4 space-y-4 min-w-0">
              <legend className="px-1 text-sm font-bold text-white">
                {page.label} <code className="ml-1 text-xs font-normal text-zinc-500">{page.path}</code>
              </legend>
              <div className="grid gap-4 lg:grid-cols-2">
                <div className="space-y-4 min-w-0">
                  <Field id={page.title} label="Title" counter={<LengthCounter value={title} range={TITLE_RANGE} />}>
                    <input id={page.title} className={inputClass} value={title} maxLength={70}
                      placeholder={page.fallbackTitle} onChange={(e) => setText(page.title, e.target.value)} />
                  </Field>
                  <Field id={page.description} label="Meta description" counter={<LengthCounter value={description} range={DESCRIPTION_RANGE} />}>
                    <textarea id={page.description} className={`${inputClass} min-h-24`} rows={3} value={description} maxLength={170}
                      placeholder={page.fallbackDescription} onChange={(e) => setText(page.description, e.target.value)} />
                  </Field>
                </div>
                <div className="min-w-0">
                  <p className="mb-1.5 text-sm font-semibold text-zinc-200">Google preview</p>
                  <SnippetPreview path={page.path} title={title.trim() || page.fallbackTitle} description={description.trim() || page.fallbackDescription} />
                </div>
              </div>
            </fieldset>
          )
        })}
      </Section>

      {/* ── Local business & GEO profile ── */}
      <Section id="profile" icon={MapPin} title="Local business & GEO profile"
        description="Plain facts AI assistants and Google use to describe you. Feeds the restaurant structured data and /llms.txt."
        action={<AiDraftButton mode="geo_summary" label="Draft summary with AI" enabled={aiEnabled}
          onDraft={({ business_summary }) => setText('business_summary', business_summary)} />}>
        <Field id="business_summary" label="Business summary"
          hint="Two or three factual sentences: what you sell, where, and how people order. No slogans."
          counter={<span className="text-xs tabular-nums text-zinc-500">{draft.business_summary.length} / 1000</span>}>
          <textarea id="business_summary" className={`${inputClass} min-h-28`} rows={4} maxLength={1000} value={draft.business_summary}
            placeholder="New Chicken Time is a fried chicken takeaway in Reigate serving burgers, wings, wraps and family buckets, with online ordering for delivery and collection."
            onChange={(e) => setText('business_summary', e.target.value)} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="serves_cuisine" label="Cuisine tags" hint="Comma separated, e.g. Fried Chicken, Burgers, Wings, Takeaway.">
            <input id="serves_cuisine" className={inputClass} value={draft.serves_cuisine} placeholder="Fried Chicken, Burgers, Wings, Takeaway"
              onChange={(e) => setText('serves_cuisine', e.target.value)} />
          </Field>
          <Field id="service_areas" label="Service areas" hint="Towns or postcode districts you deliver to, comma separated.">
            <input id="service_areas" className={inputClass} value={draft.service_areas} maxLength={500} placeholder="Reigate, Redhill, RH2"
              onChange={(e) => setText('service_areas', e.target.value)} />
          </Field>
          <Field id="price_range" label="Price range" hint="£ budget, ££ moderate, £££ premium.">
            <select id="price_range" className={inputClass} value={draft.price_range}
              onChange={(e) => setText('price_range', e.target.value)}>
              <option value="">Not set</option>
              {[...new Set(['£', '££', '£££', ...(draft.price_range ? [draft.price_range] : [])])].map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </Field>
        </div>
        {(cuisines.length > 0 || areas.length > 0) && (
          <ul aria-label="Tags as published" className="flex flex-wrap gap-2">
            {cuisines.map((c) => <li key={`c-${c}`} className="rounded-full bg-zinc-800 px-3 py-1 text-xs font-semibold text-zinc-200">{c}</li>)}
            {areas.map((a) => <li key={`a-${a}`} className="rounded-full bg-zinc-800 px-3 py-1 text-xs font-semibold text-zinc-400 ring-1 ring-inset ring-zinc-700">{a}</li>)}
          </ul>
        )}
      </Section>

      {/* ── AI crawlers & llms.txt ── */}
      <Section id="crawlers" icon={Bot} title="AI crawlers & /llms.txt"
        description="Choose which crawlers may read the site. Staff, account and API pages are always blocked.">
        <ControlRow id="ai-search-title" title="Allow AI search engines"
          badge={<StatusBadge tone={draft.allow_ai_search_bots ? 'good' : 'bad'}>{draft.allow_ai_search_bots ? 'Allowed' : 'Blocked'}</StatusBadge>}
          description={`Recommended ON. Lets ChatGPT search, Perplexity, Claude and Google/Bing find and link to you (${AI_SEARCH_BOTS.join(', ')}). Turning this off also removes you from Google and Bing results.`}
          alert={!draft.allow_ai_search_bots}>
          <Switch checked={draft.allow_ai_search_bots} onChange={() => toggle('allow_ai_search_bots')} labelledBy="ai-search-title" />
        </ControlRow>
        <ControlRow id="ai-training-title" title="Allow AI model training crawlers"
          badge={<StatusBadge tone={draft.allow_ai_training_bots ? 'warn' : 'neutral'}>{draft.allow_ai_training_bots ? 'Allowed' : 'Blocked'}</StatusBadge>}
          description={`Independent of search. Lets ${AI_TRAINING_BOTS.join(', ')} copy your pages into AI training data. Blocking them does not affect search results.`}>
          <Switch checked={draft.allow_ai_training_bots} onChange={() => toggle('allow_ai_training_bots')} labelledBy="ai-training-title" />
        </ControlRow>
        <ControlRow id="llms-title" title="Enable /llms.txt AI guide"
          badge={<StatusBadge tone={draft.llms_txt_enabled ? 'good' : 'neutral'}>{draft.llms_txt_enabled ? 'On' : 'Off'}</StatusBadge>}
          description="A plain-text summary of your business, hours, menu, deals and FAQs written for AI assistants. Updates automatically from live data.">
          <Switch checked={draft.llms_txt_enabled} onChange={() => toggle('llms_txt_enabled')} labelledBy="llms-title" />
        </ControlRow>

        <details className="group rounded-xl border border-zinc-800 bg-zinc-950/40"
          onToggle={(e) => { if ((e.currentTarget as HTMLDetailsElement).open && llmsPreview.state === 'idle') void loadLlms() }}>
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-4 text-sm font-semibold text-zinc-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-red [&::-webkit-details-marker]:hidden">
            Preview live /llms.txt
            <span className="text-xs font-normal text-zinc-500 group-open:hidden">Show</span>
            <span className="hidden text-xs font-normal text-zinc-500 group-open:inline">Hide</span>
          </summary>
          <div className="border-t border-zinc-800 p-4">
            {llmsPreview.state === 'loading' && <p className="text-sm text-zinc-400" role="status">Loading…</p>}
            {llmsPreview.state === 'off' && <p className="text-sm text-zinc-400">/llms.txt is switched off (returns 404). Turn it on and save to publish it.</p>}
            {llmsPreview.state === 'error' && <p className="text-sm text-red-300" role="alert">Could not load /llms.txt.</p>}
            {llmsPreview.state === 'ready' && (
              <pre className="max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-black/40 p-3 text-xs leading-relaxed text-zinc-300">{llmsPreview.text}</pre>
            )}
            <p className="mt-2 text-xs text-zinc-500">Shows the saved settings. Unsaved edits appear after saving.</p>
          </div>
        </details>

        <div className="flex flex-wrap gap-2">
          {QUICK_LINKS.map((l) => (
            <a key={l.href} href={l.href} target="_blank" rel="noopener noreferrer" className={secondaryLink}>
              Open {l.label} <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="sr-only">(opens in a new tab)</span>
            </a>
          ))}
        </div>
      </Section>

      {(changed > 0 || saving || justSaved) && (
        <SaveBar changed={changed} saving={saving} justSaved={justSaved} onSave={save}
          onDiscard={() => { setDraft(seoDraftFromSettings(settings)); setServerError(null) }} />
      )}
    </div>
  )
}

