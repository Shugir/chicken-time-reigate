/**
 * Per-route metadata with admin overrides.
 *
 * Resolution order for every field:
 *   page-supplied value  ->  admin override for this route  ->  auto fallback
 *
 * A blank override string means "not overridden", so clearing a field in the
 * admin panel restores the auto value rather than emitting an empty tag.
 */

import type { Metadata } from 'next'
import { absoluteUrl } from './site-config'
import type { SeoOverride } from '../marketing-settings'

export interface MetadataInput {
  siteUrl:     string
  path:        string
  fallbackTitle:       string
  fallbackDescription: string
  defaultOgImage:      string | null
  siteName:            string
  /** Page data that beats an override, e.g. the deal's own artwork. */
  image?:      string | null
  overrides?:  Record<string, SeoOverride>
}

const MAX_DESCRIPTION = 160

/** Cuts on a word boundary so a description never ends mid-word in a SERP. */
export function truncate(text: string, max = MAX_DESCRIPTION): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (clean.length <= max) return clean
  const cut = clean.slice(0, max)
  const lastSpace = cut.lastIndexOf(' ')
  return (lastSpace > 0 ? cut.slice(0, lastSpace) : cut).trim()
}

/** Admin routes are never indexed, whatever the overrides say. */
const PRIVATE_PREFIXES = ['/admin', '/kitchen', '/account', '/driver', '/checkout', '/api', '/sign-in', '/sign-up', '/track']

export function isPrivatePath(path: string): boolean {
  return PRIVATE_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`))
}

export function buildMetadata(input: MetadataInput): Metadata {
  const override = input.overrides?.[input.path] ?? {}

  const title       = override.title?.trim()       || input.fallbackTitle
  const description = truncate(override.description?.trim() || input.fallbackDescription)
  const image       = input.image?.trim()
    || override.ogImage?.trim()
    || input.defaultOgImage?.trim()
    || null

  const canonical = absoluteUrl(input.path, input.siteUrl)
  const privatePath = isPrivatePath(input.path)

  return {
    title,
    description,
    alternates: { canonical },
    openGraph: {
      title,
      description,
      url: canonical,
      siteName: input.siteName,
      type: 'website',
      locale: 'en_GB',
      ...(image ? { images: [{ url: absoluteUrl(image, input.siteUrl), alt: title }] } : {}),
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      ...(image ? { images: [absoluteUrl(image, input.siteUrl)] } : {}),
    },
    robots: {
      index:  !privatePath,
      follow: !privatePath,
    },
  }
}
