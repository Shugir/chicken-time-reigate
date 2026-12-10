/**
 * Pure campaign helpers for the admin Social & Tracking page and the storefront
 * WhatsApp button: wa.me links, UTM-tagged campaign links, starter captions and
 * QR codes. Client-safe: no server-only imports.
 */
import QRCode from 'qrcode'
import { normalizeWhatsAppNumber } from '@/lib/marketing-settings'

/** Official wa.me click-to-chat link, or null when the number is not valid. */
export function buildWhatsAppLink(number: unknown, message?: string | null): string | null {
  const digits = normalizeWhatsAppNumber(number)
  if (!digits) return null
  const text = message?.trim()
  return text ? `https://wa.me/${digits}?text=${encodeURIComponent(text)}` : `https://wa.me/${digits}`
}

export const CAMPAIGN_PLATFORMS = ['facebook', 'instagram', 'tiktok', 'x', 'youtube', 'whatsapp'] as const
export type CampaignPlatform = (typeof CAMPAIGN_PLATFORMS)[number]

/** `caption` is the phrase used in starter captions ("Check out our menu at …"). */
export const CAMPAIGN_DESTINATIONS = [
  { label: 'Home',       path: '/',      caption: 'our website' },
  { label: 'Deals',      path: '/deals', caption: 'our deals' },
  { label: 'Order/Menu', path: '/order', caption: 'our menu' },
] as const

const DEAL_ID = /^[A-Za-z0-9_-]+$/
const DEAL_PATH = /^\/deals\/[A-Za-z0-9_-]+$/

/** `/deals/<dealId>` for a safe id, otherwise null. */
export function dealPath(dealId: string): string | null {
  return DEAL_ID.test(dealId) ? `/deals/${dealId}` : null
}

const SLUG_MAX = 60

/** URL-safe utm_campaign value: lowercase a-z, 0-9 and single hyphens, at most 60 chars. */
export function slugCampaign(name: string): string {
  const slug = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, SLUG_MAX)
    .replace(/-+$/, '')
  return slug || 'promo'
}

export interface CampaignUrlInput {
  siteUrl?:  string
  path:      string
  platform:  CampaignPlatform
  campaign:  string
}

/**
 * Site link tagged with utm_source/medium/campaign. Only the known destinations
 * and `/deals/<safe id>` are accepted, so no relative-escape, protocol-relative
 * or absolute URL can be smuggled in through `path`.
 */
export function buildCampaignUrl({ siteUrl = 'https://newchickentime.com', path, platform, campaign }: CampaignUrlInput): string {
  if (!CAMPAIGN_PLATFORMS.includes(platform)) throw new Error(`Unknown platform: ${String(platform)}`)
  const known = CAMPAIGN_DESTINATIONS.some((d) => d.path === path)
  if (!known && !DEAL_PATH.test(path)) throw new Error(`Invalid campaign path: ${path}`)
  const params = new URLSearchParams({
    utm_source:   platform,
    utm_medium:   platform === 'whatsapp' ? 'messaging' : 'social',
    utm_campaign: slugCampaign(campaign),
  })
  return `${siteUrl.replace(/\/+$/, '')}${path}?${params}`
}

export interface CaptionInput {
  platform:         CampaignPlatform
  /** Phrase completing "Check out … at": a destination's `caption`, or a deal's name. */
  destinationLabel: string
  url:              string
}

const CAPTIONS: Record<CampaignPlatform, (label: string) => string> = {
  facebook:  (l) => `Fancy some proper crispy chicken? Check out ${l} at Chicken Time Reigate and order for collection or delivery.`,
  instagram: (l) => `Fresh, crispy and made to order. Check out ${l} at Chicken Time Reigate. #ChickenTimeReigate #Reigate #FriedChicken`,
  tiktok:    (l) => `Crunch time in Reigate. Check out ${l} at Chicken Time. #ChickenTimeReigate #Reigate #FoodTok`,
  x:         (l) => `Hungry? Check out ${l} at Chicken Time Reigate.`,
  youtube:   (l) => `Check out ${l} at Chicken Time Reigate: fresh, crispy chicken in Reigate.`,
  whatsapp:  (l) => `Hi! Check out ${l} at Chicken Time Reigate.`,
}

/** Short starter caption for the platform, always ending with the link. */
export function starterCaption({ platform, destinationLabel, url }: CaptionInput): string {
  return `${CAPTIONS[platform](destinationLabel)}\n\n${url}`
}

/** QR code as an SVG document string. */
export function qrSvg(text: string): Promise<string> {
  return QRCode.toString(text, { type: 'svg', margin: 2, errorCorrectionLevel: 'M' })
}

/** QR code as a 1024px PNG data URL (print-ready). */
export function qrPngDataUrl(text: string): Promise<string> {
  return QRCode.toDataURL(text, { width: 1024, margin: 2, errorCorrectionLevel: 'M' })
}
