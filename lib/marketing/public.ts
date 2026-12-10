/**
 * The public slice of marketing settings: what the storefront may see.
 *
 * Everything is re-validated here even though the admin API validates on write,
 * so a row edited by hand (or written before a rule existed) can never put an
 * off-platform link or a script-breaking tracking ID on the public site.
 */
import {
  SOCIAL_PLATFORMS,
  TIKTOK_PIXEL_ID_PATTERN,
  validateSocialUrl,
  type MarketingSettings,
  type SocialPlatform,
} from '@/lib/marketing-settings'
import { buildWhatsAppLink } from '@/lib/marketing/campaign'
import { sanitizeGa4Id, sanitizeGtmId, sanitizePixelId } from '@/lib/seo/analytics'

export interface PublicSocialLink {
  platform: SocialPlatform
  label:    string
  url:      string
}

export interface PublicMarketing {
  socials:  PublicSocialLink[]
  whatsapp: { link: string; showFloating: boolean } | null
  tracking: { ga4: string | null; gtm: string | null; metaPixel: string | null; tiktokPixel: string | null }
}

export const EMPTY_PUBLIC_MARKETING: PublicMarketing = Object.freeze({
  socials:  [],
  whatsapp: null,
  tracking: { ga4: null, gtm: null, metaPixel: null, tiktokPixel: null },
}) as PublicMarketing

function sanitizeTikTok(value: string | null): string | null {
  const v = value?.trim()
  return v && TIKTOK_PIXEL_ID_PATTERN.test(v) ? v : null
}

export function toPublicMarketing(s: MarketingSettings): PublicMarketing {
  const socials: PublicSocialLink[] = []
  for (const [platform, { label, column }] of Object.entries(SOCIAL_PLATFORMS) as [SocialPlatform, (typeof SOCIAL_PLATFORMS)[SocialPlatform]][]) {
    const url = validateSocialUrl(platform, s[column])
    if (url) socials.push({ platform, label, url })
  }

  const link = s.whatsapp_enabled ? buildWhatsAppLink(s.whatsapp_number, s.whatsapp_message) : null

  return {
    socials,
    whatsapp: link ? { link, showFloating: s.whatsapp_show_floating } : null,
    tracking: {
      ga4:         sanitizeGa4Id(s.ga4_measurement_id),
      gtm:         sanitizeGtmId(s.gtm_container_id),
      metaPixel:   sanitizePixelId(s.meta_pixel_id),
      tiktokPixel: sanitizeTikTok(s.tiktok_pixel_id),
    },
  }
}
