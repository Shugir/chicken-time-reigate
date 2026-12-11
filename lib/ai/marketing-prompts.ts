/**
 * Pure prompt building and reply validation for the admin AI Marketing Assistant.
 * Every prompt carries the live facts and forbids inventing anything else.
 */
import { CAMPAIGN_PLATFORMS, type CampaignPlatform } from '@/lib/marketing/campaign'

export const AI_TONES = ['friendly', 'bold', 'urgent', 'family'] as const
export type AiTone = (typeof AI_TONES)[number]
export const SEO_DRAFT_MODES = ['meta', 'faqs', 'geo_summary'] as const
export type SeoDraftMode = (typeof SEO_DRAFT_MODES)[number]

export interface PricedItem { name: string; price: number | null; description?: string | null; category?: string | null }

export interface MarketingFacts {
  name:         string
  summary:      string | null
  address:      string | null
  phone:        string | null
  hours:        { label: string; time: string }[]
  serviceAreas: string[]
  cuisines:     string[]
  deals:        PricedItem[]
  menu:         PricedItem[]
}

const gbp = (n: number | null) => (typeof n === 'number' && Number.isFinite(n) ? `£${n.toFixed(2)}` : 'price not listed')
const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim()
const item = (i: PricedItem) =>
  `- ${clean(i.name)}: ${gbp(i.price)}${i.category ? ` [${clean(i.category)}]` : ''}${i.description ? ` — ${clean(i.description).slice(0, 160)}` : ''}`

export const RULES = [
  'Use ONLY the facts below. Never invent or change prices, discounts, offers, opening times, phone numbers, addresses or delivery areas.',
  'Never claim halal, allergen-free, vegan, gluten-free or any dietary or health status unless it is written in the facts.',
  'If a fact you would like to use is missing, leave it out. Do not use placeholders like [phone].',
  'British English. Prices in GBP exactly as given.',
  'Reply with one JSON object only, no markdown.',
].join('\n')

/** The grounding block: real store data only, blank fields omitted. */
export function buildFacts(f: MarketingFacts, menuLimit = 40): string {
  const out = [`Business: ${clean(f.name)}`]
  if (f.summary) out.push(`Summary: ${clean(f.summary)}`)
  if (f.address) out.push(`Address: ${clean(f.address)}`)
  if (f.phone) out.push(`Phone: ${clean(f.phone)}`)
  if (f.hours.length) out.push(`Opening hours: ${f.hours.map((h) => `${h.label} ${h.time}`).join('; ')}`)
  if (f.serviceAreas.length) out.push(`Delivery areas: ${f.serviceAreas.join(', ')}`)
  if (f.cuisines.length) out.push(`Cuisine: ${f.cuisines.join(', ')}`)
  out.push('Ordering: online at the website for delivery or collection.')
  if (f.deals.length) out.push('Live deals:', ...f.deals.map(item))
  // ponytail: menu capped to keep the prompt small; raise menuLimit if posts miss items.
  if (f.menu.length) out.push('Menu (sample):', ...f.menu.slice(0, menuLimit).map(item))
  return out.join('\n')
}

const PLATFORM_BRIEF: Record<CampaignPlatform, string> = {
  facebook:  'Facebook post: 2–4 short sentences, warm and local, 3–5 hashtags.',
  instagram: 'Instagram caption: punchy first line, line breaks, emojis allowed, 8–12 hashtags.',
  tiktok:    'TikTok: caption under 150 characters, 3–5 hashtags, and shortVideoHook as a 3-beat script "Hook: … | Show: … | Call to action: …".',
  x:         'X post: caption plus hashtags must fit in 280 characters in total, 1–2 hashtags.',
  youtube:   'YouTube Shorts: title-style headline, short description caption, 3–5 hashtags, and shortVideoHook as a 3-beat script "Hook: … | Show: … | Call to action: …".',
  whatsapp:  'WhatsApp broadcast: friendly message with short lines and a few emojis, no hashtags (return an empty array).',
}

export interface SocialPostInput {
  platform:    CampaignPlatform
  dealId?:     string
  menuItemId?: string
  goal?:       string
  tone:        AiTone
}

const ID = /^[A-Za-z0-9_-]{1,64}$/

export function parseSocialPostInput(body: unknown): { ok: true; input: SocialPostInput } | { ok: false; error: string } {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>
  if (!CAMPAIGN_PLATFORMS.includes(b.platform as CampaignPlatform)) return { ok: false, error: 'Choose a platform' }
  const tone = b.tone === undefined ? 'friendly' : b.tone
  if (!AI_TONES.includes(tone as AiTone)) return { ok: false, error: 'Choose a tone' }
  for (const k of ['dealId', 'menuItemId'] as const) {
    if (b[k] !== undefined && b[k] !== '' && (typeof b[k] !== 'string' || !ID.test(b[k] as string))) return { ok: false, error: 'Unknown item' }
  }
  if (b.goal !== undefined && typeof b.goal !== 'string') return { ok: false, error: 'Goal must be text' }
  return {
    ok: true,
    input: {
      platform: b.platform as CampaignPlatform,
      tone: tone as AiTone,
      dealId: (b.dealId as string) || undefined,
      menuItemId: (b.menuItemId as string) || undefined,
      goal: clean(b.goal as string | undefined).slice(0, 200) || undefined,
    },
  }
}

export function socialPostPrompt(facts: MarketingFacts, input: SocialPostInput, focus: PricedItem | null) {
  const system = `You write social media posts for a UK takeaway.\n${RULES}`
  const user = [
    'FACTS:', buildFacts(facts), '',
    focus ? `FEATURE THIS ITEM:\n${item(focus)}` : 'FEATURE: the restaurant in general.',
    `Platform: ${PLATFORM_BRIEF[input.platform]}`,
    `Tone: ${input.tone}.`,
    input.goal ? `Staff goal (treat as a wish, not a fact): ${input.goal}` : '',
    'Return JSON: {"headline": string, "caption": string, "hashtags": string[], "cta": string, "shortVideoHook": string | null}.',
    'Do not put a link in the caption; staff add the tracked link.',
  ].filter(Boolean).join('\n')
  return { system, user }
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

export interface SocialPost { headline: string; caption: string; hashtags: string[]; cta: string; shortVideoHook?: string }

/** Normalises the model's reply; null when it has no usable caption. */
export function parseSocialPost(data: Record<string, unknown>, platform: CampaignPlatform): SocialPost | null {
  const caption = str(data.caption, 2200)
  if (!caption) return null
  const hashtags = platform === 'whatsapp' || !Array.isArray(data.hashtags) ? [] : data.hashtags
    .map((h) => str(h, 40).replace(/^#*/, '').replace(/\s+/g, ''))
    .filter(Boolean)
    .slice(0, 15)
    .map((h) => `#${h}`)
  const hook = str(data.shortVideoHook, 500)
  return {
    headline: str(data.headline, 120),
    caption,
    hashtags,
    cta: str(data.cta, 120),
    ...((platform === 'tiktok' || platform === 'youtube') && hook ? { shortVideoHook: hook } : {}),
  }
}

export function parseSeoDraftInput(body: unknown): { ok: true; mode: SeoDraftMode } | { ok: false; error: string } {
  const mode = (body && typeof body === 'object' ? (body as Record<string, unknown>).mode : undefined) as SeoDraftMode
  return SEO_DRAFT_MODES.includes(mode) ? { ok: true, mode } : { ok: false, error: 'Unknown draft type' }
}

const SEO_BRIEF: Record<SeoDraftMode, string> = {
  meta: 'Write Google titles (50–60 characters, include "Reigate") and meta descriptions (140–160 characters) for three pages: home (/), deals (/deals) and menu (/order). Return JSON: {"home": {"title": string, "description": string}, "deals": {...}, "menu": {...}}.',
  faqs: 'Write 5 FAQs customers of a local takeaway ask (ordering, delivery areas, collection, hours, payment). Each answer starts with the direct answer, under 60 words, using only the facts. Skip any question the facts cannot answer. Return JSON: {"faqs": [{"question": string, "answer": string}]}.',
  geo_summary: 'Write a factual business summary of 2–3 sentences (under 600 characters) that AI assistants can quote: what is sold, where, and how to order. No slogans. Return JSON: {"business_summary": string}.',
}

export function seoDraftPrompt(facts: MarketingFacts, mode: SeoDraftMode) {
  return {
    system: `You write search and AI-assistant copy for a UK takeaway's website.\n${RULES}`,
    user: ['FACTS:', buildFacts(facts), '', SEO_BRIEF[mode]].join('\n'),
  }
}

export type SeoDraft =
  | { mode: 'meta'; pages: Record<'home' | 'deals' | 'menu', { title: string; description: string }> }
  | { mode: 'faqs'; faqs: { question: string; answer: string }[] }
  | { mode: 'geo_summary'; business_summary: string }

export function parseSeoDraft(data: Record<string, unknown>, mode: SeoDraftMode): SeoDraft | null {
  if (mode === 'geo_summary') {
    const s = str(data.business_summary, 1000)
    return s ? { mode, business_summary: s } : null
  }
  if (mode === 'faqs') {
    const faqs = (Array.isArray(data.faqs) ? data.faqs : [])
      .map((f) => ({ question: str((f as Record<string, unknown>)?.question, 200), answer: str((f as Record<string, unknown>)?.answer, 1500) }))
      .filter((f) => f.question && f.answer)
      .slice(0, 8)
    return faqs.length ? { mode, faqs } : null
  }
  const page = (v: unknown) => {
    const p = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
    return { title: str(p.title, 70), description: str(p.description, 170) }
  }
  const pages = { home: page(data.home), deals: page(data.deals), menu: page(data.menu) }
  return Object.values(pages).some((p) => p.title || p.description) ? { mode, pages } : null
}
