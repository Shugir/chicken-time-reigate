/**
 * Site-wide default metadata for the root layout. Pages with their own metadata
 * (lib/seo/page-seo.ts) override these fields; this only fills the gaps.
 * Blank marketing settings yield exactly the original static metadata.
 */
import type { Metadata } from 'next'
import { GSC_TOKEN_PATTERN, type MarketingSettings } from '@/lib/marketing-settings'
import { absoluteUrl } from './site-config'
import { brandIcons, customBrandLogo } from '@/lib/brand-logo'

export const ROOT_TITLE = 'Chicken Time Reigate'
export const ROOT_DESCRIPTION = 'Fresh, crispy chicken delivered fast in Reigate. Order burgers, wings, sides and drinks.'

const blank = (v: string | null) => v?.trim() || null

export function buildRootMetadata(s: MarketingSettings, siteUrl: string): Metadata {
  const meta: Metadata = { title: ROOT_TITLE, description: ROOT_DESCRIPTION }

  const ogTitle = blank(s.og_title)
  const ogDescription = blank(s.og_description)
  const image = blank(s.default_og_image_url)
  if (ogTitle || ogDescription || image) {
    const title = ogTitle ?? ROOT_TITLE
    const description = ogDescription ?? ROOT_DESCRIPTION
    const imageUrl = image ? absoluteUrl(image, siteUrl) : null
    meta.openGraph = {
      title, description, siteName: ROOT_TITLE, type: 'website', locale: 'en_GB',
      ...(imageUrl ? { images: [{ url: imageUrl, alt: title }] } : {}),
    }
    meta.twitter = {
      card: imageUrl ? 'summary_large_image' : 'summary', title, description,
      ...(imageUrl ? { images: [imageUrl] } : {}),
    }
  }

  const token = blank(s.gsc_verification)
  if (token && GSC_TOKEN_PATTERN.test(token)) meta.verification = { google: token }

  return meta
}

/**
 * Root metadata plus the live brand: favicon, shortcut and Apple touch icon all point at
 * /api/brand-icon?v=<logo version>, and a saved logo stands in for a missing default
 * share image (the same fallback lib/seo/page-seo.ts uses).
 */
export function buildBrandedRootMetadata(s: MarketingSettings, siteUrl: string, logoUrl: string | null | undefined): Metadata {
  const logo = customBrandLogo(logoUrl)
  const settings = logo && !blank(s.default_og_image_url) ? { ...s, default_og_image_url: logo } : s
  return { ...buildRootMetadata(settings, siteUrl), icons: brandIcons(logoUrl) }
}
