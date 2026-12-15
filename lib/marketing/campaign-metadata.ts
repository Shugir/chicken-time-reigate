import type { Metadata } from 'next'
import { absoluteUrl } from '@/lib/seo/site-config'
import { SITE_NAME } from '@/lib/seo/page-seo'
import type { CampaignRow } from './campaigns'

/**
 * The /c/<slug> share card: the campaign's own title and description, and its image,
 * else the deal's photo, else the site share image. noindex so search engines keep
 * the real page; link-preview crawlers still read every og: and twitter: tag.
 */
export function campaignMetadata(
  c: Pick<CampaignRow, 'slug' | 'og_title' | 'og_description' | 'image_url'>,
  opts: { siteUrl: string; dealImage: string | null; siteImage: string | null },
): Metadata {
  const image = c.image_url || opts.dealImage || opts.siteImage || null
  const imageUrl = image ? absoluteUrl(image, opts.siteUrl) : null
  const url = absoluteUrl(`/c/${c.slug}`, opts.siteUrl)
  return {
    title: { absolute: c.og_title },
    description: c.og_description,
    alternates: { canonical: url },
    openGraph: {
      title: c.og_title,
      description: c.og_description,
      url,
      siteName: SITE_NAME,
      type: 'website',
      locale: 'en_GB',
      ...(imageUrl ? { images: [{ url: imageUrl, alt: c.og_title }] } : {}),
    },
    twitter: {
      card: 'summary_large_image',
      title: c.og_title,
      description: c.og_description,
      ...(imageUrl ? { images: [imageUrl] } : {}),
    },
    robots: { index: false, follow: true },
  }
}
