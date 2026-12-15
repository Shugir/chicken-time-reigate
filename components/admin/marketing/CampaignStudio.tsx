'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import {
  Copy, CopyPlus, Download, ImagePlus, Link2, Loader2, QrCode, RefreshCw, Save, Sparkles, Trash2, UploadCloud, Wand2,
} from 'lucide-react'
import { AI_TONES, type AiTone } from '@/lib/ai/marketing-prompts'
import { CAMPAIGN_PLATFORMS, slugCampaign, type CampaignPlatform } from '@/lib/marketing/campaign'
import {
  campaignShareUrl, composePost, FIXED_TARGETS, initialVisual, OG_DESCRIPTION_MAX, OG_TITLE_MAX, SHARE_HOST, shareImage,
  targetPathFor, type CampaignPack, type CampaignRow, type CampaignTarget, type GeneratedCopy, type PlatformPost, type TargetType, type VisualState,
} from '@/lib/marketing/campaigns'
import { Field, Section, inputClass } from '@/components/admin/settings/settings-ui'
import { AiOffNote, requestAi } from './ai-ui'
import { CampaignShareCard } from './CampaignShareCard'
import { Counter } from './Counter'
import {
  copyText, downloadImage, downloadQr, platformLabel, primaryButton, secondaryButton,
} from './studio-ui'

const ASPECTS = [
  { id: 'og', label: 'Link card 1.91:1' },
  { id: 'square', label: 'Square 1:1' },
  { id: 'story', label: 'Story 9:16' },
] as const
type Aspect = (typeof ASPECTS)[number]['id']

const PAGE_TARGETS: Array<{ type: keyof typeof FIXED_TARGETS; label: string }> = [
  { type: 'home', label: 'Home page' },
  { type: 'deals', label: 'All deals' },
  { type: 'menu', label: 'Menu / order' },
]

const X_LIMIT = 280
const API = '/api/admin/marketing/campaigns'
const gbp = (n: number | null) => (n === null ? null : `£${n.toFixed(2)}`)
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init)
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json?.error || 'Something went wrong. Try again.')
  return json as T
}
const jsonInit = (method: string, body: unknown): RequestInit => ({
  method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
})

/** `home:`, `deal:<id>` or `item:<id>`, scoped to the campaign being edited. */
export const targetKeyFor = (editingId: string | null, type: TargetType, id: string) => `${editingId ?? 'new'}|${type}:${id}`

export interface CampaignStudioProps {
  deals: CampaignTarget[]
  menuItems: CampaignTarget[]
  aiEnabled: boolean
  textModels: string[]
  imageModels: string[]
  siteImage: string | null
}

export function CampaignStudio({ deals, menuItems, aiEnabled, textModels, imageModels, siteImage }: CampaignStudioProps) {
  // Step 1: target and goal
  const [targetType, setTargetType] = useState<TargetType>('home')
  const [targetId, setTargetId] = useState('')
  const [tone, setTone] = useState<AiTone>('friendly')
  const [goal, setGoal] = useState('')
  const [platforms, setPlatforms] = useState<CampaignPlatform[]>([...CAMPAIGN_PLATFORMS])
  const [textModel, setTextModel] = useState(textModels[0] ?? '')
  const [imageModel, setImageModel] = useState(imageModels[0] ?? '')

  // Step 2: the pack (editable)
  const [name, setName] = useState('')
  const [ogTitle, setOgTitle] = useState('')
  const [ogDescription, setOgDescription] = useState('')
  const [imagePrompt, setImagePrompt] = useState('')
  const [posts, setPosts] = useState<GeneratedCopy>({})
  const [copyTab, setCopyTab] = useState<CampaignPlatform>('facebook')

  // Saved campaign being edited, and the shelf
  const [saved, setSaved] = useState<CampaignRow | null>(null)
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([])
  const [shelfState, setShelfState] = useState<'loading' | 'ready' | 'error'>('loading')

  const [busy, setBusy] = useState<null | 'pack' | 'image' | 'upload' | 'save'>(null)
  const [aspect, setAspect] = useState<Aspect>('og')
  const fileRef = useRef<HTMLInputElement>(null)

  const target = targetType === 'deal' ? deals.find((d) => d.id === targetId)
    : targetType === 'item' ? menuItems.find((m) => m.id === targetId) : undefined
  const targetPath = targetPathFor(targetType, targetType === 'deal' ? targetId : null)
  const targetKey = targetKeyFor(saved?.id ?? null, targetType, targetId)
  const itemImage = target?.imageUrl ?? null

  // Step 3: the visual is tied to targetKey, so switching deal, item or campaign drops it.
  const [visual, setVisual] = useState<VisualState>(() => initialVisual(targetKey))
  const image = shareImage(visual, targetKey, itemImage, siteImage)
  const ownImage = shareImage(visual, targetKey, itemImage, null)

  const shareUrl = saved ? campaignShareUrl(saved.slug) : null
  const shareLabel = saved ? `${SHARE_HOST}/c/${saved.slug}` : `${SHARE_HOST}/c/${slugCampaign(name || target?.name || 'your-campaign')}-····`
  const fileBase = `chicken-time-${saved?.slug ?? slugCampaign(name)}`

  const loadShelf = useCallback(async () => {
    setShelfState('loading')
    try {
      setCampaigns((await api<{ campaigns: CampaignRow[] }>(API)).campaigns)
      setShelfState('ready')
    } catch {
      setShelfState('error')
    }
  }, [])
  useEffect(() => {
    let live = true
    api<{ campaigns: CampaignRow[] }>(API).then(
      (r) => { if (live) { setCampaigns(r.campaigns); setShelfState('ready') } },
      () => { if (live) setShelfState('error') },
    )
    return () => { live = false }
  }, [])

  function pickTarget(value: string) {
    const [type, id = ''] = value.split(':') as [TargetType, string?]
    setTargetType(type)
    setTargetId(id)
    setVisual(initialVisual(targetKeyFor(saved?.id ?? null, type, id)))
    // Starter copy from the real item until the AI or staff write their own.
    const picked = type === 'deal' ? deals.find((d) => d.id === id) : type === 'item' ? menuItems.find((m) => m.id === id) : undefined
    if (picked && !ogTitle && !Object.keys(posts).length) {
      const p = gbp(picked.price)
      setName(picked.name)
      setOgTitle(`${picked.name}${p ? ` – ${p}` : ''}`.slice(0, OG_TITLE_MAX))
      setOgDescription('Order online for delivery or collection from Chicken Time Reigate.')
    }
  }

  function togglePlatform(p: CampaignPlatform) {
    setPlatforms((list) => (list.includes(p) ? (list.length > 1 ? list.filter((x) => x !== p) : list) : CAMPAIGN_PLATFORMS.filter((x) => x === p || list.includes(x))))
  }

  async function buildPack() {
    setBusy('pack')
    try {
      const pack = await requestAi<CampaignPack>('campaign-pack', {
        targetType, platforms, tone, textModel,
        goal: goal.trim() || undefined,
        dealId: targetType === 'deal' ? targetId : undefined,
        menuItemId: targetType === 'item' ? targetId : undefined,
      })
      setName(pack.campaignName)
      setOgTitle(pack.ogTitle)
      setOgDescription(pack.ogDescription)
      setImagePrompt(pack.imagePrompt)
      setPosts(pack.posts)
      setCopyTab((Object.keys(pack.posts)[0] as CampaignPlatform) ?? 'facebook')
      toast.success('Campaign drafted. Check it, pick a picture, then save.')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'The AI Assistant is unavailable right now.')
    } finally {
      setBusy(null)
    }
  }

  async function generate() {
    const key = targetKey
    setBusy('image')
    try {
      const { imageUrl } = await requestAi<{ imageUrl: string }>('generate-image', { prompt: imagePrompt, imageModel, aspectRatio: aspect })
      setVisual({ targetKey: key, source: 'generate', url: imageUrl })
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Image generation is unavailable right now.')
    } finally {
      setBusy(null)
    }
  }

  async function upload(file: File) {
    const key = targetKey
    setBusy('upload')
    try {
      const fd = new FormData()
      fd.append('file', file)
      const { imageUrl } = await api<{ imageUrl: string }>(`${API}/upload-image`, { method: 'POST', body: fd })
      setVisual({ targetKey: key, source: 'upload', url: imageUrl })
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Upload failed')
    } finally {
      setBusy(null)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const payload = () => ({
    name: name.trim() || target?.name || 'Chicken Time campaign',
    target_path: targetPath,
    deal_id: targetType === 'deal' ? targetId : null,
    menu_item_id: targetType === 'item' ? targetId : null,
    platform: platforms.length === 1 ? platforms[0] : 'multi',
    utm_campaign: slugCampaign(name || target?.name || 'campaign'),
    og_title: ogTitle.trim() || target?.name || 'Chicken Time Reigate',
    og_description: ogDescription.trim() || 'Order online for delivery or collection from Chicken Time Reigate.',
    image_url: ownImage,
    generated_copy: posts,
  })

  async function save() {
    if (!targetPath) return toast.error('Choose what the campaign links to')
    setBusy('save')
    try {
      const { campaign } = saved
        ? await api<{ campaign: CampaignRow }>(`${API}/${saved.id}`, jsonInit('PATCH', payload()))
        : await api<{ campaign: CampaignRow }>(API, jsonInit('POST', payload()))
      // Same picture, now keyed to the saved campaign so the preview keeps it.
      setVisual((v) => ({ ...v, targetKey: targetKeyFor(campaign.id, targetType, targetId) }))
      setSaved(campaign)
      setCampaigns((list) => [campaign, ...list.filter((c) => c.id !== campaign.id)])
      toast.success(saved ? 'Campaign updated' : 'Campaign saved. Your link is ready.')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Save failed')
    } finally {
      setBusy(null)
    }
  }

  function loadCampaign(c: CampaignRow) {
    const type: TargetType = c.target_path === '/' ? 'home' : c.target_path === '/deals' ? 'deals'
      : c.target_path.startsWith('/deals/') ? 'deal' : c.menu_item_id ? 'item' : 'menu'
    const id = type === 'deal' ? c.deal_id ?? '' : type === 'item' ? c.menu_item_id ?? '' : ''
    setSaved(c)
    setTargetType(type)
    setTargetId(id)
    setName(c.name)
    setOgTitle(c.og_title)
    setOgDescription(c.og_description)
    setPosts(c.generated_copy)
    const ps = Object.keys(c.generated_copy) as CampaignPlatform[]
    if (ps.length) { setPlatforms(CAMPAIGN_PLATFORMS.filter((p) => ps.includes(p))); setCopyTab(ps[0]) }
    setVisual({ targetKey: targetKeyFor(c.id, type, id), source: c.image_url ? 'upload' : 'item', url: c.image_url })
    document.getElementById('studio')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  function startNew() {
    setSaved(null)
    setName(''); setOgTitle(''); setOgDescription(''); setImagePrompt(''); setPosts({})
    setVisual(initialVisual(targetKeyFor(null, targetType, targetId)))
  }

  async function duplicate(c: CampaignRow) {
    try {
      const { campaign } = await api<{ campaign: CampaignRow }>(API, jsonInit('POST', {
        ...c, name: `${c.name} (copy)`.slice(0, 120),
      }))
      setCampaigns((list) => [campaign, ...list])
      toast.success('Campaign duplicated')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not duplicate')
    }
  }

  async function remove(c: CampaignRow) {
    if (!window.confirm(`Delete “${c.name}”? Its /c/${c.slug} link will stop working.`)) return
    try {
      await api(`${API}/${c.id}`, { method: 'DELETE' })
      setCampaigns((list) => list.filter((x) => x.id !== c.id))
      if (saved?.id === c.id) startNew()
      toast.success('Campaign deleted')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not delete')
    }
  }

  const post = posts[copyTab]
  const editPost = (key: keyof PlatformPost, value: string) => setPosts((all) => {
    const p = all[copyTab]
    if (!p) return all
    const next: PlatformPost = key === 'hashtags'
      // Keep a trailing empty token so the space just typed survives; it is dropped on copy and save.
      ? { ...p, hashtags: value.split(/\s+/).map((h) => (h ? `#${h.replace(/^#*/, '')}` : '')) }
      : { ...p, [key]: value }
    return { ...all, [copyTab]: next }
  })
  const postText = useMemo(() => (post ? composePost(post, shareUrl) : ''), [post, shareUrl])
  const overX = copyTab === 'x' && postText.length > X_LIMIT
  const copyTabs = CAMPAIGN_PLATFORMS.filter((p) => posts[p])

  const visualChoice = visual.targetKey === targetKey ? visual.source : 'item'

  return (
    <Section id="studio" icon={Wand2} title="AI Campaign Studio"
      description="Pick what to promote, let AI draft the posts from your live prices, choose a picture, then save a share link with its own preview card.">
      {!aiEnabled && <AiOffNote />}

      {/* ── Step 1 ── */}
      <fieldset className="space-y-5 min-w-0">
        <legend className="mb-3 text-sm font-bold text-white">1. What are you promoting?</legend>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field id="studio-target" label="Campaign links to">
            <select id="studio-target" className={inputClass} value={`${targetType}:${targetId}`} onChange={(e) => pickTarget(e.target.value)}>
              <optgroup label="Pages">
                {PAGE_TARGETS.map((t) => <option key={t.type} value={`${t.type}:`}>{t.label}</option>)}
              </optgroup>
              {deals.length > 0 && (
                <optgroup label="Live deals">
                  {deals.map((d) => <option key={d.id} value={`deal:${d.id}`}>{d.name}{d.price !== null ? ` – ${gbp(d.price)}` : ''}</option>)}
                </optgroup>
              )}
              {menuItems.length > 0 && (
                <optgroup label="Menu items">
                  {menuItems.map((m) => <option key={m.id} value={`item:${m.id}`}>{m.name}{m.price !== null ? ` – ${gbp(m.price)}` : ''}</option>)}
                </optgroup>
              )}
            </select>
          </Field>
          <Field id="studio-goal" label="Goal (optional)">
            <input id="studio-goal" className={inputClass} value={goal} maxLength={200} onChange={(e) => setGoal(e.target.value)}
              placeholder="Busy Friday night, push collection" />
          </Field>
        </div>

        {target && (
          <div className="flex items-center gap-3 rounded-xl border border-zinc-800 bg-zinc-950/40 p-3 min-w-0">
            {target.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- menu photos live on Supabase storage
              <img key={target.imageUrl} src={target.imageUrl} alt="" className="h-14 w-14 shrink-0 rounded-lg object-cover bg-zinc-800" />
            ) : (
              <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg bg-zinc-800 text-[10px] text-zinc-500">No photo</span>
            )}
            <div className="min-w-0">
              <p className="text-sm font-semibold text-white break-words">{target.name}</p>
              <p className="text-sm text-zinc-400 tabular-nums">{target.price !== null ? `${gbp(target.price)} live price` : 'Price not listed'}</p>
            </div>
          </div>
        )}

        <div className="grid gap-5 sm:grid-cols-3">
          <Field id="studio-tone" label="Tone">
            <select id="studio-tone" className={inputClass} value={tone} onChange={(e) => setTone(e.target.value as AiTone)}>
              {AI_TONES.map((t) => <option key={t} value={t}>{capital(t)}</option>)}
            </select>
          </Field>
          <Field id="studio-text-model" label="Writing model">
            <select id="studio-text-model" className={inputClass} value={textModel} onChange={(e) => setTextModel(e.target.value)}>
              {textModels.map((m) => <option key={m} value={m}>{m.split('/')[1] ?? m}</option>)}
            </select>
          </Field>
          <Field id="studio-image-model" label="Image model">
            <select id="studio-image-model" className={inputClass} value={imageModel} onChange={(e) => setImageModel(e.target.value)}>
              {imageModels.map((m) => <option key={m} value={m}>{m.split('/')[1] ?? m}</option>)}
            </select>
          </Field>
        </div>

        <div role="group" aria-label="Platforms" className="flex flex-wrap gap-2">
          {CAMPAIGN_PLATFORMS.map((p) => {
            const on = platforms.includes(p)
            return (
              <button key={p} type="button" aria-pressed={on} onClick={() => togglePlatform(p)}
                className={`min-h-11 rounded-lg border px-3 text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-red ${on ? 'border-brand-red bg-brand-red/15 text-white' : 'border-zinc-700 text-zinc-400 hover:text-white'}`}>
                {platformLabel(p)}
              </button>
            )
          })}
        </div>
      </fieldset>

      {/* ── Step 2 ── */}
      <div className="border-t border-zinc-800 pt-5 space-y-3">
        <p className="text-sm font-bold text-white">2. Draft it</p>
        <button type="button" className={`${primaryButton} w-full sm:w-auto`} disabled={!aiEnabled || busy !== null || !targetPath} onClick={buildPack}>
          {busy === 'pack' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Sparkles className="h-4 w-4" aria-hidden="true" />}
          {busy === 'pack' ? 'Building campaign…' : Object.keys(posts).length ? 'Rebuild with AI' : 'Build Campaign with AI'}
        </button>
        <p className="text-xs text-zinc-500">Uses your live prices, opening hours and delivery areas only. Always check before posting.</p>
      </div>

      {/* ── Step 3 + preview ── */}
      <div className="border-t border-zinc-800 pt-5 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
        <div className="space-y-5 min-w-0">
          <p className="text-sm font-bold text-white">3. Share card and picture</p>
          <Field id="studio-name" label="Campaign name" hint={`Reports show it as “${slugCampaign(name || 'campaign')}”.`}>
            <input id="studio-name" className={inputClass} value={name} maxLength={120} onChange={(e) => setName(e.target.value)}
              placeholder="Friday wings deal" aria-describedby="studio-name-hint" />
          </Field>
          <Field id="studio-og-title" label="Share title" counter={<Counter value={ogTitle} max={OG_TITLE_MAX} />}>
            <input id="studio-og-title" className={inputClass} value={ogTitle} onChange={(e) => setOgTitle(e.target.value)} />
          </Field>
          <Field id="studio-og-description" label="Share description" counter={<Counter value={ogDescription} max={OG_DESCRIPTION_MAX} />}>
            <textarea id="studio-og-description" rows={3} className={`${inputClass} resize-y`} value={ogDescription}
              onChange={(e) => setOgDescription(e.target.value)} />
          </Field>

          <div role="radiogroup" aria-label="Picture" className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {([
              ['item', ImagePlus, targetType === 'deal' ? 'Deal photo' : 'Menu photo'],
              ['upload', UploadCloud, 'Upload photo'],
              ['generate', Wand2, 'Generate with FLUX'],
            ] as const).map(([id, Icon, label]) => (
              <button key={id} type="button" role="radio" aria-checked={visualChoice === id}
                onClick={() => {
                  if (id === 'upload') return fileRef.current?.click()
                  setVisual((v) => (v.targetKey === targetKey ? { ...v, source: id } : { targetKey, source: id, url: null }))
                }}
                className={`flex min-h-11 items-center justify-center gap-2 rounded-lg border px-3 text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-red ${visualChoice === id ? 'border-brand-red bg-brand-red/15 text-white' : 'border-zinc-700 text-zinc-300 hover:bg-zinc-800'}`}>
                {busy === 'upload' && id === 'upload' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Icon className="h-4 w-4" aria-hidden="true" />}
                {label}
              </button>
            ))}
          </div>
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" tabIndex={-1} aria-hidden="true"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f) }} />
          {visualChoice === 'item' && !itemImage && (
            <p className="text-xs text-zinc-500">{target ? 'This item has no photo yet; the site share image is used.' : 'Pages use the site share image unless you upload or generate one.'}</p>
          )}

          {visualChoice === 'generate' && (
            <div className="space-y-4 rounded-xl border border-zinc-800 bg-zinc-950/40 p-4">
              <Field id="studio-image-prompt" label="Picture description" hint="Food, setting and light only. No text is drawn in the image.">
                <textarea id="studio-image-prompt" rows={3} className={`${inputClass} resize-y`} value={imagePrompt} maxLength={1000}
                  onChange={(e) => setImagePrompt(e.target.value)} aria-describedby="studio-image-prompt-hint"
                  placeholder="Golden crispy wings on a dark slate board, warm light, close-up" />
              </Field>
              <div role="radiogroup" aria-label="Picture shape" className="flex flex-wrap gap-2">
                {ASPECTS.map((a) => (
                  <button key={a.id} type="button" role="radio" aria-checked={aspect === a.id} onClick={() => setAspect(a.id)}
                    className={`min-h-11 rounded-lg border px-3 text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-red ${aspect === a.id ? 'border-brand-red text-white' : 'border-zinc-700 text-zinc-400 hover:text-white'}`}>
                    {a.label}
                  </button>
                ))}
              </div>
              <button type="button" className={`${secondaryButton} w-full sm:w-auto`} disabled={!aiEnabled || busy !== null || !imagePrompt.trim()} onClick={generate}>
                {busy === 'image' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <RefreshCw className="h-4 w-4" aria-hidden="true" />}
                {busy === 'image' ? 'Generating… up to 35s' : visual.source === 'generate' && visual.url && visual.targetKey === targetKey ? 'Regenerate' : 'Generate image'}
              </button>
            </div>
          )}
        </div>

        <div className="min-w-0 lg:sticky lg:top-24 self-start">
          <CampaignShareCard image={image} title={ogTitle} description={ogDescription} link={shareLabel} />
        </div>
      </div>

      {/* ── Copy per platform ── */}
      {copyTabs.length > 0 && (
        <div className="border-t border-zinc-800 pt-5 space-y-4 min-w-0">
          <p className="text-sm font-bold text-white">Posts</p>
          <div role="tablist" aria-label="Platform posts" className="flex gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {copyTabs.map((p) => (
              <button key={p} type="button" role="tab" aria-selected={copyTab === p} onClick={() => setCopyTab(p)}
                className={`min-h-11 shrink-0 rounded-lg px-3 text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-red ${copyTab === p ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-white'}`}>
                {platformLabel(p)}
              </button>
            ))}
          </div>
          {post && (
            <div role="tabpanel" aria-label={`${platformLabel(copyTab)} post`} className="space-y-4">
              <Field id="studio-headline" label="Headline">
                <input id="studio-headline" className={inputClass} value={post.headline} onChange={(e) => editPost('headline', e.target.value)} />
              </Field>
              <Field id="studio-caption" label="Caption">
                <textarea id="studio-caption" rows={5} className={`${inputClass} resize-y`} value={post.caption} onChange={(e) => editPost('caption', e.target.value)} />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="studio-cta" label="Call to action">
                  <input id="studio-cta" className={inputClass} value={post.cta} onChange={(e) => editPost('cta', e.target.value)} />
                </Field>
                {copyTab !== 'whatsapp' && (
                  <Field id="studio-hashtags" label="Hashtags">
                    <input id="studio-hashtags" className={inputClass} value={post.hashtags.join(' ')} onChange={(e) => editPost('hashtags', e.target.value)} />
                  </Field>
                )}
              </div>
              {post.shortVideoHook !== undefined && (
                <Field id="studio-hook" label="Short video script" hint="Film to this; it is not part of the copied post.">
                  <textarea id="studio-hook" rows={3} className={`${inputClass} resize-y`} value={post.shortVideoHook}
                    onChange={(e) => editPost('shortVideoHook', e.target.value)} aria-describedby="studio-hook-hint" />
                </Field>
              )}
              <p className={`text-xs tabular-nums ${overX ? 'font-semibold text-red-400' : 'text-zinc-500'}`} role={overX ? 'alert' : undefined}>
                {overX ? `${postText.length} / ${X_LIMIT} characters: too long for X, trim the caption.` : `${postText.length} characters${copyTab === 'x' ? ` / ${X_LIMIT}` : ''}`}
              </p>
              <button type="button" className={`${secondaryButton} w-full sm:w-auto`} disabled={!shareUrl} onClick={() => copyText(postText, 'Post and link')}>
                <Copy className="h-4 w-4" aria-hidden="true" /> Copy Post + Link
              </button>
              {!shareUrl && <p className="text-xs text-zinc-500">Save the campaign first to get its link.</p>}
            </div>
          )}
        </div>
      )}

      {/* ── Save and share ── */}
      <div className="border-t border-zinc-800 pt-5 space-y-3">
        <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap">
          <button type="button" className={primaryButton} disabled={busy !== null || !targetPath} onClick={save}>
            {busy === 'save' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Save className="h-4 w-4" aria-hidden="true" />}
            {saved ? 'Update campaign' : 'Save campaign'}
          </button>
          {saved && <button type="button" className={secondaryButton} onClick={startNew}>New campaign</button>}
        </div>
        {shareUrl && (
          <div className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-950/40 p-4 min-w-0">
            <Field id="studio-link" label="Your campaign link">
              <input id="studio-link" readOnly value={shareUrl} className={`${inputClass} text-zinc-300`} onFocus={(e) => e.currentTarget.select()} />
            </Field>
            <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap">
              <button type="button" className={secondaryButton} onClick={() => copyText(shareUrl, 'Link')}><Link2 className="h-4 w-4" aria-hidden="true" /> Copy link</button>
              <button type="button" className={secondaryButton} onClick={() => downloadQr(shareUrl, fileBase, 'png')}><QrCode className="h-4 w-4" aria-hidden="true" /> QR (PNG)</button>
              <button type="button" className={secondaryButton} onClick={() => downloadQr(shareUrl, fileBase, 'svg')}><QrCode className="h-4 w-4" aria-hidden="true" /> QR (SVG)</button>
              <button type="button" className={secondaryButton} disabled={!image} onClick={() => image && downloadImage(image, fileBase)}><Download className="h-4 w-4" aria-hidden="true" /> Download image</button>
            </div>
          </div>
        )}
      </div>

      {/* ── Saved campaigns ── */}
      <div className="border-t border-zinc-800 pt-5 space-y-3 min-w-0">
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm font-bold text-white">Saved campaigns</p>
          <button type="button" className={secondaryButton} onClick={loadShelf} aria-label="Reload saved campaigns">
            <RefreshCw className={`h-4 w-4 ${shelfState === 'loading' ? 'animate-spin' : ''}`} aria-hidden="true" />
          </button>
        </div>
        {shelfState === 'error' && <p className="text-sm text-red-300">Could not load saved campaigns. Reload to try again.</p>}
        {shelfState === 'ready' && campaigns.length === 0 && <p className="text-sm text-zinc-500">No campaigns saved yet. Save one above to get a share link.</p>}
        <ul className="grid gap-3 sm:grid-cols-2">
          {campaigns.map((c) => {
            const url = campaignShareUrl(c.slug)
            return (
              <li key={c.id} className={`min-w-0 rounded-xl border bg-zinc-950/40 p-3 ${saved?.id === c.id ? 'border-brand-red' : 'border-zinc-800'}`}>
                <div className="flex gap-3 min-w-0">
                  {c.image_url ? (
                    // eslint-disable-next-line @next/next/no-img-element -- campaign images live on Supabase storage
                    <img key={c.image_url} src={c.image_url} alt="" className="h-14 w-14 shrink-0 rounded-lg object-cover bg-zinc-800" />
                  ) : <span className="h-14 w-14 shrink-0 rounded-lg bg-zinc-800" aria-hidden="true" />}
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white break-words">{c.name}</p>
                    <p className="text-xs text-zinc-500 break-all">/c/{c.slug}</p>
                  </div>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button type="button" className={secondaryButton} onClick={() => loadCampaign(c)}>Open</button>
                  <button type="button" className={secondaryButton} onClick={() => copyText(url, 'Link')}><Link2 className="h-4 w-4" aria-hidden="true" /> Link</button>
                  <button type="button" className={secondaryButton} onClick={() => downloadQr(url, `chicken-time-${c.slug}`, 'png')}><QrCode className="h-4 w-4" aria-hidden="true" /> QR</button>
                  <button type="button" className={secondaryButton} onClick={() => duplicate(c)}><CopyPlus className="h-4 w-4" aria-hidden="true" /> Duplicate</button>
                  <button type="button" className={`${secondaryButton} col-span-2 text-red-300 hover:bg-red-950/40`} onClick={() => remove(c)}>
                    <Trash2 className="h-4 w-4" aria-hidden="true" /> Delete
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
      </div>
    </Section>
  )
}
