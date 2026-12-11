'use client'

import { useState } from 'react'
import toast from 'react-hot-toast'
import { Copy, Loader2, Sparkles } from 'lucide-react'
import { AI_TONES, type AiTone, type SocialPost } from '@/lib/ai/marketing-prompts'
import { buildCampaignUrl, CAMPAIGN_PLATFORMS, dealPath, type CampaignPlatform } from '@/lib/marketing/campaign'
import type { DealOption } from '@/lib/marketing-settings-server'
import type { MenuItemOption } from '@/lib/ai/marketing-context-server'
import { Field, Section, inputClass } from '@/components/admin/settings/settings-ui'
import { copyText, platformLabel, secondaryButton } from './PromoLinkCard'
import { AiOffNote, requestAi } from './ai-ui'

const primaryButton =
  'inline-flex min-h-11 items-center justify-center gap-2 px-4 rounded-lg bg-brand-red text-sm font-semibold text-white hover:bg-red-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-red'

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** Joins the edited fields into the text staff paste into the app. */
export function composePost(p: SocialPost, link: string | null): string {
  return [p.headline, p.caption, p.cta, link, p.hashtags.join(' ')].map((s) => s?.trim()).filter(Boolean).join('\n\n')
}

/** AI Social Post Writer: picks a live deal or menu item, drafts copy, staff edit and copy it. Saves nothing. */
export function AiSocialPostCard({ deals: allDeals, menuItems, aiEnabled }: { deals: DealOption[]; menuItems: MenuItemOption[]; aiEnabled: boolean }) {
  // Same rule as the promo link and the API: only ids that make a safe /deals/<id> path.
  const deals = allDeals.filter((d) => dealPath(d.id))
  const [subject, setSubject] = useState('') // '', 'deal:<id>' or 'item:<id>'
  const [platform, setPlatform] = useState<CampaignPlatform>('instagram')
  const [tone, setTone] = useState<AiTone>('friendly')
  const [goal, setGoal] = useState('')
  const [busy, setBusy] = useState(false)
  const [post, setPost] = useState<SocialPost | null>(null)
  const [appendLink, setAppendLink] = useState(true)

  const [kind, id] = subject.split(':') as ['deal' | 'item' | '', string | undefined]
  const subjectName = (kind === 'deal' ? deals : menuItems).find((o) => o.id === id)?.name
  let link: string | null = null
  try {
    link = buildCampaignUrl({ path: (kind === 'deal' && id && dealPath(id)) || '/order', platform, campaign: subjectName ?? 'ai post' })
  } catch {
    link = null
  }

  const generate = async () => {
    setBusy(true)
    try {
      setPost(await requestAi<SocialPost>('social-post', {
        platform, tone, goal: goal.trim() || undefined,
        dealId: kind === 'deal' ? id : undefined,
        menuItemId: kind === 'item' ? id : undefined,
      }))
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'The AI Assistant is unavailable right now.')
    } finally {
      setBusy(false)
    }
  }

  const edit = (key: 'headline' | 'caption' | 'cta' | 'shortVideoHook', value: string) => setPost((p) => (p ? { ...p, [key]: value } : p))
  const text = post ? composePost(post, appendLink ? link : null) : ''
  const overX = platform === 'x' && text.length > 280

  return (
    <Section id="ai-post" icon={Sparkles} title="AI social post writer"
      description="Drafts a post from your live prices and deals. Check it, edit it, then copy it into the app you post from.">
      {!aiEnabled && <AiOffNote />}
      <div className="grid gap-5 sm:grid-cols-2">
        <Field id="ai-subject" label="Post about">
          <select id="ai-subject" className={inputClass} value={subject} onChange={(e) => setSubject(e.target.value)}>
            <option value="">The restaurant in general</option>
            {deals.length > 0 && (
              <optgroup label="Active deals">
                {deals.map((d) => <option key={d.id} value={`deal:${d.id}`}>{d.name}</option>)}
              </optgroup>
            )}
            {menuItems.length > 0 && (
              <optgroup label="Menu items">
                {menuItems.map((m) => <option key={m.id} value={`item:${m.id}`}>{m.name}</option>)}
              </optgroup>
            )}
          </select>
        </Field>
        <Field id="ai-platform" label="Platform">
          <select id="ai-platform" className={inputClass} value={platform} onChange={(e) => setPlatform(e.target.value as CampaignPlatform)}>
            {CAMPAIGN_PLATFORMS.map((p) => <option key={p} value={p}>{platformLabel(p)}</option>)}
          </select>
        </Field>
        <Field id="ai-tone" label="Tone">
          <select id="ai-tone" className={inputClass} value={tone} onChange={(e) => setTone(e.target.value as AiTone)}>
            {AI_TONES.map((t) => <option key={t} value={t}>{capital(t)}</option>)}
          </select>
        </Field>
        <Field id="ai-goal" label="Goal (optional)">
          <input id="ai-goal" className={inputClass} value={goal} maxLength={200} onChange={(e) => setGoal(e.target.value)}
            placeholder="Busy Friday night, push collection" />
        </Field>
      </div>
      <div>
        <button type="button" className={`${primaryButton} w-full sm:w-auto`} disabled={!aiEnabled || busy} onClick={generate}>
          {busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Sparkles className="w-4 h-4" aria-hidden="true" />}
          {busy ? 'Writing…' : post ? 'Generate again' : 'Generate post'}
        </button>
      </div>

      {post && (
        <div className="space-y-5 border-t border-zinc-800 pt-5">
          <Field id="ai-headline" label="Headline">
            <input id="ai-headline" className={inputClass} value={post.headline} onChange={(e) => edit('headline', e.target.value)} />
          </Field>
          <Field id="ai-caption" label="Caption">
            <textarea id="ai-caption" rows={5} className={`${inputClass} resize-y`} value={post.caption} onChange={(e) => edit('caption', e.target.value)} />
          </Field>
          <Field id="ai-cta" label="Call to action">
            <input id="ai-cta" className={inputClass} value={post.cta} onChange={(e) => edit('cta', e.target.value)} />
          </Field>
          {post.hashtags.length > 0 && (
            <Field id="ai-hashtags" label="Hashtags">
              <input id="ai-hashtags" className={inputClass} value={post.hashtags.join(' ')}
                onChange={(e) => setPost({ ...post, hashtags: e.target.value.split(/\s+/).filter(Boolean) })} />
            </Field>
          )}
          {post.shortVideoHook !== undefined && (
            <Field id="ai-hook" label="Short video script" hint="Film to this; it is not part of the copied post.">
              <textarea id="ai-hook" rows={3} className={`${inputClass} resize-y`} value={post.shortVideoHook}
                onChange={(e) => edit('shortVideoHook', e.target.value)} aria-describedby="ai-hook-hint" />
            </Field>
          )}
          <label className="flex min-h-11 items-center gap-3 text-sm text-zinc-200">
            <input type="checkbox" className="h-5 w-5 accent-brand-red" checked={appendLink} disabled={!link} onChange={(e) => setAppendLink(e.target.checked)} />
            Add the tracked promo link
          </label>
          <Field id="ai-final" label="Post to copy" hint={overX ? `${text.length} / 280 characters: too long for X, trim the caption.` : `${text.length} characters`}>
            <textarea id="ai-final" rows={7} readOnly value={text} aria-describedby="ai-final-hint"
              className={`${inputClass} text-zinc-300 resize-y tabular-nums`} />
          </Field>
          <div>
            <button type="button" className={`${secondaryButton} w-full sm:w-auto`} onClick={() => copyText(text, 'Post')}>
              <Copy className="w-4 h-4" aria-hidden="true" /> Copy post
            </button>
          </div>
        </div>
      )}
    </Section>
  )
}
