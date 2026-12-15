/**
 * Pure rules for the AI Campaign Studio and the public /c/<slug> share page:
 * target allow-list, slugs, landing URLs, request parsing, the AI campaign-pack
 * prompt and reply, and which image the share card shows. Client-safe.
 */
import { CAMPAIGN_PLATFORMS, slugCampaign, type CampaignPlatform } from './campaign'
import { AI_TONES, RULES, buildFacts, type AiTone, type MarketingFacts, type PricedItem } from '@/lib/ai/marketing-prompts'
import { truncate } from '@/lib/seo/metadata'

export const STORED_PLATFORMS = [...CAMPAIGN_PLATFORMS, 'multi'] as const
export type StoredPlatform = (typeof STORED_PLATFORMS)[number]

export const OG_TITLE_MAX = 60
export const OG_DESCRIPTION_MAX = 155
export const SHARE_HOST = 'newchickentime.com'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v)

export const FIXED_TARGETS = { home: '/', deals: '/deals', menu: '/order' } as const
export type TargetType = keyof typeof FIXED_TARGETS | 'deal' | 'item'

/** Only `/`, `/deals`, `/order` and `/deals/<uuid>`: nothing else can become a campaign destination. */
export function isAllowedTargetPath(path: unknown): path is string {
  if (typeof path !== 'string') return false
  if ((Object.values(FIXED_TARGETS) as string[]).includes(path)) return true
  return path.startsWith('/deals/') && isUuid(path.slice('/deals/'.length))
}

/** Where a campaign lands: a deal's own page, the menu for a menu item, or a fixed page. */
export function targetPathFor(type: TargetType, dealId?: string | null): string | null {
  if (type === 'deal') return isUuid(dealId) ? `/deals/${dealId}` : null
  if (type === 'item') return FIXED_TARGETS.menu
  return FIXED_TARGETS[type] ?? null
}

const SUFFIX_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789'

export function randomSuffix(length = 4): string {
  const bytes = new Uint8Array(length)
  crypto.getRandomValues(bytes)
  return [...bytes].map((b) => SUFFIX_CHARS[b % SUFFIX_CHARS.length]).join('')
}

/** `friday-wings-deal-x9a2`: the campaign name made URL-safe plus a short random tail. */
export function campaignSlug(name: string, suffix = randomSuffix()): string {
  const base = slugCampaign(name).slice(0, 60).replace(/-+$/, '')
  return `${base}-${suffix}`
}

export const isCampaignSlug = (v: unknown): v is string =>
  typeof v === 'string' && v.length >= 3 && v.length <= 80 && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(v)

/** The tagged storefront URL a human visitor is sent on to. Unsafe targets fall back to home. */
export function campaignLandingPath(c: { target_path: string; platform: string; utm_campaign: string }): string {
  const path = isAllowedTargetPath(c.target_path) ? c.target_path : '/'
  const params = new URLSearchParams({
    utm_source: (STORED_PLATFORMS as readonly string[]).includes(c.platform) ? c.platform : 'social',
    utm_medium: 'social',
    utm_campaign: slugCampaign(c.utm_campaign),
  })
  return `${path}?${params}`
}

export const campaignShareUrl = (slug: string, siteUrl = `https://${SHARE_HOST}`) => `${siteUrl.replace(/\/+$/, '')}/c/${slug}`

/** Clips on a word boundary with an ellipsis, so an og:title never exceeds its limit. */
export function clip(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (clean.length <= max) return clean
  return `${truncate(clean, max - 1)}…`
}

// ── Generated copy ───────────────────────────────────────────────────────

export interface PlatformPost { headline: string; caption: string; hashtags: string[]; cta: string; shortVideoHook?: string }
export type GeneratedCopy = Partial<Record<CampaignPlatform, PlatformPost>>

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\r\n/g, '\n').trim().slice(0, max) : '')

export function parsePost(raw: unknown, platform: CampaignPlatform): PlatformPost | null {
  const d = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const caption = str(d.caption, 2200)
  if (!caption) return null
  const hashtags = platform === 'whatsapp' || !Array.isArray(d.hashtags) ? [] : d.hashtags
    .map((h) => str(h, 40).replace(/^#*/, '').replace(/\s+/g, ''))
    .filter(Boolean)
    .slice(0, 15)
    .map((h) => `#${h}`)
  const hook = str(d.shortVideoHook, 500)
  return {
    headline: str(d.headline, 120),
    caption,
    hashtags,
    cta: str(d.cta, 120),
    ...((platform === 'tiktok' || platform === 'youtube') && hook ? { shortVideoHook: hook } : {}),
  }
}

export function parseGeneratedCopy(raw: unknown): GeneratedCopy {
  const d = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>
  const out: GeneratedCopy = {}
  for (const p of CAMPAIGN_PLATFORMS) {
    const post = parsePost(d[p], p)
    if (post) out[p] = post
  }
  return out
}

/** The text staff paste into the app: headline, caption, call to action, link, hashtags. */
export function composePost(p: PlatformPost, link: string | null): string {
  return [p.headline, p.caption, p.cta, link, p.hashtags.join(' ')].map((s) => s?.trim()).filter(Boolean).join('\n\n')
}

// ── Saved campaign input ─────────────────────────────────────────────────

export interface CampaignRow {
  id: string
  slug: string
  name: string
  target_path: string
  deal_id: string | null
  menu_item_id: string | null
  platform: StoredPlatform
  utm_campaign: string
  og_title: string
  og_description: string
  image_url: string | null
  generated_copy: GeneratedCopy
  created_at: string
  updated_at: string
}

export type CampaignWrite = Omit<CampaignRow, 'id' | 'slug' | 'created_at' | 'updated_at'>

type Parsed<T> = { ok: true; value: T } | { ok: false; error: string }

function httpsImage(v: unknown): string | null | undefined {
  if (v === null || v === '') return null
  if (typeof v !== 'string') return undefined
  try {
    const u = new URL(v.trim())
    return u.protocol === 'https:' && v.length <= 1000 ? u.toString() : undefined
  } catch {
    return undefined
  }
}

/**
 * Validates a create (all fields) or a patch (only the fields sent).
 * Accepts the snake_case column names; unknown keys are ignored.
 */
export function parseCampaignWrite(body: unknown, partial: boolean): Parsed<Partial<CampaignWrite>> {
  const b = (body && typeof body === 'object' && !Array.isArray(body) ? body : {}) as Record<string, unknown>
  const out: Partial<CampaignWrite> = {}
  const has = (k: string) => b[k] !== undefined
  const need = (k: string) => !partial || has(k)

  if (need('name')) {
    const name = str(b.name, 120)
    if (!name) return { ok: false, error: 'Give the campaign a name' }
    out.name = name
  }
  if (need('target_path')) {
    if (!isAllowedTargetPath(b.target_path)) return { ok: false, error: 'That link destination is not allowed' }
    out.target_path = b.target_path
  }
  for (const k of ['deal_id', 'menu_item_id'] as const) {
    if (!has(k)) continue
    if (b[k] === null || b[k] === '') out[k] = null
    else if (isUuid(b[k])) out[k] = b[k] as string
    else return { ok: false, error: 'Unknown deal or menu item' }
  }
  if (need('platform')) {
    if (!(STORED_PLATFORMS as readonly unknown[]).includes(b.platform)) return { ok: false, error: 'Choose a platform' }
    out.platform = b.platform as StoredPlatform
  }
  if (need('utm_campaign')) {
    const raw = typeof b.utm_campaign === 'string' && b.utm_campaign.trim() ? b.utm_campaign : out.name ?? ''
    out.utm_campaign = slugCampaign(raw)
  }
  if (need('og_title')) {
    const t = str(b.og_title, 200)
    if (!t) return { ok: false, error: 'Add a share title' }
    out.og_title = clip(t, OG_TITLE_MAX)
  }
  if (need('og_description')) {
    const d = str(b.og_description, 500)
    if (!d) return { ok: false, error: 'Add a share description' }
    out.og_description = clip(d, OG_DESCRIPTION_MAX)
  }
  if (has('image_url') || !partial) {
    const img = httpsImage(b.image_url ?? null)
    if (img === undefined) return { ok: false, error: 'The image must be an https:// link' }
    out.image_url = img
  }
  if (has('generated_copy') || !partial) out.generated_copy = parseGeneratedCopy(b.generated_copy)

  // A deal page target must name that deal; a deal id never rides along with another target.
  if (out.target_path !== undefined) {
    out.deal_id = out.target_path.startsWith('/deals/') ? out.target_path.slice('/deals/'.length) : null
  }
  if (partial && Object.keys(out).length === 0) return { ok: false, error: 'Nothing to update' }
  return { ok: true, value: out }
}

/** Normalises a database row (jsonb, nulls) into the shape the client uses. */
export function toCampaignRow(r: Record<string, unknown>): CampaignRow {
  return {
    id: String(r.id),
    slug: String(r.slug),
    name: String(r.name ?? ''),
    target_path: String(r.target_path ?? '/'),
    deal_id: (r.deal_id as string | null) ?? null,
    menu_item_id: (r.menu_item_id as string | null) ?? null,
    platform: (STORED_PLATFORMS as readonly unknown[]).includes(r.platform) ? (r.platform as StoredPlatform) : 'multi',
    utm_campaign: String(r.utm_campaign ?? ''),
    og_title: String(r.og_title ?? ''),
    og_description: String(r.og_description ?? ''),
    image_url: (r.image_url as string | null) ?? null,
    generated_copy: parseGeneratedCopy(r.generated_copy),
    created_at: String(r.created_at ?? ''),
    updated_at: String(r.updated_at ?? ''),
  }
}

// ── AI campaign pack ─────────────────────────────────────────────────────

export const PACK_TARGET_TYPES = ['home', 'deals', 'menu', 'deal', 'item'] as const

export interface CampaignPackInput {
  targetType: TargetType
  dealId?: string
  menuItemId?: string
  goal?: string
  tone: AiTone
  platforms: CampaignPlatform[]
  textModel?: string
}

export function parseCampaignPackInput(body: unknown): Parsed<CampaignPackInput> {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>
  if (!(PACK_TARGET_TYPES as readonly unknown[]).includes(b.targetType)) return { ok: false, error: 'Choose what the campaign is for' }
  const targetType = b.targetType as TargetType
  if (targetType === 'deal' && !isUuid(b.dealId)) return { ok: false, error: 'Choose a live deal' }
  if (targetType === 'item' && !isUuid(b.menuItemId)) return { ok: false, error: 'Choose a menu item' }
  const tone = b.tone === undefined ? 'friendly' : b.tone
  if (!(AI_TONES as readonly unknown[]).includes(tone)) return { ok: false, error: 'Choose a tone' }
  const platforms = Array.isArray(b.platforms)
    ? CAMPAIGN_PLATFORMS.filter((p) => (b.platforms as unknown[]).includes(p))
    : []
  if (!platforms.length) return { ok: false, error: 'Choose at least one platform' }
  if (b.goal !== undefined && typeof b.goal !== 'string') return { ok: false, error: 'Goal must be text' }
  if (b.textModel !== undefined && typeof b.textModel !== 'string') return { ok: false, error: 'Unknown model' }
  return {
    ok: true,
    value: {
      targetType,
      dealId: targetType === 'deal' ? (b.dealId as string) : undefined,
      menuItemId: targetType === 'item' ? (b.menuItemId as string) : undefined,
      goal: str(b.goal, 200).replace(/\s+/g, ' ') || undefined,
      tone: tone as AiTone,
      platforms,
      textModel: (b.textModel as string) || undefined,
    },
  }
}

const PLATFORM_BRIEF: Record<CampaignPlatform, string> = {
  facebook:  '2–4 short warm, local sentences, 3–5 hashtags.',
  instagram: 'punchy first line, line breaks, emojis allowed, 8–12 hashtags.',
  tiktok:    'caption under 150 characters, 3–5 hashtags, shortVideoHook as "Hook: … | Show: … | Call to action: …".',
  x:         'caption plus hashtags under 240 characters in total, 1–2 hashtags.',
  youtube:   'Shorts title as headline, short description caption, 3–5 hashtags, shortVideoHook as "Hook: … | Show: … | Call to action: …".',
  whatsapp:  'friendly broadcast message, short lines, a few emojis, empty hashtags array.',
}

const PAGE_FOCUS: Record<'home' | 'deals' | 'menu', string> = {
  home: 'the restaurant in general',
  deals: 'the deals page as a whole (use only the live deals listed)',
  menu: 'the full menu for delivery or collection',
}

export function campaignPackPrompt(facts: MarketingFacts, input: CampaignPackInput, focus: PricedItem | null) {
  const system = `You plan social media campaigns for a UK takeaway.\n${RULES}`
  const shape = input.platforms
    .map((p) => `"${p}": {"headline": string, "caption": string, "hashtags": string[], "cta": string, "shortVideoHook": string | null}`)
    .join(', ')
  const user = [
    'FACTS:', buildFacts(facts), '',
    focus ? `FEATURE THIS ITEM:\n- ${focus.name}: ${typeof focus.price === 'number' ? `£${focus.price.toFixed(2)}` : 'price not listed'}${focus.description ? ` — ${focus.description.slice(0, 160)}` : ''}`
      : `FEATURE: ${PAGE_FOCUS[input.targetType as 'home' | 'deals' | 'menu'] ?? PAGE_FOCUS.home}.`,
    `Tone: ${input.tone}.`,
    input.goal ? `Staff goal (treat as a wish, not a fact): ${input.goal}` : '',
    'Platform briefs:',
    ...input.platforms.map((p) => `- ${p}: ${PLATFORM_BRIEF[p]}`),
    `ogTitle: link-card title, at most ${OG_TITLE_MAX} characters. ogDescription: at most ${OG_DESCRIPTION_MAX} characters.`,
    'imagePrompt: a photographic food scene for an image model. Describe only food, setting, light and camera. NO text, words, letters, logos, prices or signage in the image.',
    'Do not put links in any caption; staff add the tracked link.',
    `Return JSON: {"campaignName": string, "ogTitle": string, "ogDescription": string, "imagePrompt": string, "posts": {${shape}}}.`,
  ].filter(Boolean).join('\n')
  return { system, user }
}

export interface CampaignPack {
  campaignName: string
  utmCampaign: string
  ogTitle: string
  ogDescription: string
  imagePrompt: string
  posts: GeneratedCopy
}

const NO_TEXT = 'No text, no words, no letters, no logos, no watermark.'

/** Validates the model's pack; null when there is no title or no usable post. */
export function parseCampaignPack(data: Record<string, unknown>, platforms: CampaignPlatform[], fallbackName: string): CampaignPack | null {
  const postsRaw = (data.posts && typeof data.posts === 'object' ? data.posts : {}) as Record<string, unknown>
  const posts: GeneratedCopy = {}
  for (const p of platforms) {
    const post = parsePost(postsRaw[p], p)
    if (post) posts[p] = post
  }
  const ogTitle = clip(str(data.ogTitle, 200), OG_TITLE_MAX)
  if (!ogTitle || Object.keys(posts).length === 0) return null
  const campaignName = str(data.campaignName, 80) || fallbackName
  const scene = str(data.imagePrompt, 800)
    // Belt and braces: strip any quoted words the model asked to be written into the picture.
    .replace(/["“”][^"“”]*["“”]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  return {
    campaignName,
    utmCampaign: slugCampaign(campaignName),
    ogTitle,
    ogDescription: clip(str(data.ogDescription, 500) || ogTitle, OG_DESCRIPTION_MAX),
    imagePrompt: `${scene || 'Golden crispy fried chicken on a dark slate board, warm restaurant light, shallow depth of field'}. ${NO_TEXT}`,
    posts,
  }
}

/** A live deal or menu item the studio can promote, with its real photo and live price. */
export interface CampaignTarget { id: string; name: string; price: number | null; imageUrl: string | null }

// ── Share-card image ─────────────────────────────────────────────────────

export type VisualSource = 'item' | 'upload' | 'generate'

/** The picked visual, tied to the target it was picked for. */
export interface VisualState { targetKey: string; source: VisualSource; url: string | null }

export const initialVisual = (targetKey: string): VisualState => ({ targetKey, source: 'item', url: null })

/**
 * What the share card shows right now. A visual picked for another target (or another
 * saved campaign) is ignored, so switching never keeps showing the previous image.
 */
export function shareImage(visual: VisualState, targetKey: string, itemImage: string | null, siteImage: string | null): string | null {
  if (visual.targetKey === targetKey && visual.source !== 'item' && visual.url) return visual.url
  return itemImage || siteImage || null
}
