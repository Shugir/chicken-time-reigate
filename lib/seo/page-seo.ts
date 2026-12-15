/**
 * Route-level SEO helpers.
 *
 * Each page calls `pageMetadata()` with its own auto-generated values. The
 * helper layers the admin override on top, builds the Restaurant node from the
 * current settings, and resolves the fallback chain for the business identity:
 *
 *   marketing_settings field  ->  store_settings field  ->  nothing
 *
 * Opening hours are only ever read from store_settings.
 */

import type { Metadata } from 'next'
import { unstable_cache } from 'next/cache'
import { getMarketingSettings, getStoreBasics } from '../marketing-settings-server'
import { getSiteUrl, absoluteUrl } from './site-config'
import { buildMetadata, withPageCopy } from './metadata'
import { buildRestaurantSchema, type RestaurantInput } from './jsonld'
import { splitList, type MarketingSettings } from '../marketing-settings'
import type { StoreBasics } from '../marketing-settings-server'
import { brandLogo, customBrandLogo } from '@/lib/brand-logo'

export const SITE_NAME = 'Chicken Time Reigate'

export interface PageSeoInput {
  /** Canonical path, e.g. "/deals". Used as the override key too. */
  path: string
  title: string
  description: string
  /** Page artwork that outranks both the route override and the default. */
  image?: string | null
}

export async function loadSeoContext(): Promise<{
  settings: MarketingSettings
  store: StoreBasics
  siteUrl: string
}> {
  const [settings, store] = await Promise.all([getMarketingSettings(), getStoreBasics()])
  return { settings, store, siteUrl: getSiteUrl() }
}

/**
 * loadSeoContext behind the root layout's 5-minute cache (same tag, so a
 * marketing save refreshes it). For pages that should stay prerendered.
 */
export const loadSeoContextCached = unstable_cache(loadSeoContext, ['seo-context'], {
  revalidate: 300,
  tags: ['marketing-settings'],
})

export function pageMetadata(
  input: PageSeoInput,
  context: { settings: MarketingSettings; siteUrl: string },
): Metadata {
  return buildMetadata({
    siteUrl: context.siteUrl,
    path: input.path,
    fallbackTitle: input.title,
    fallbackDescription: input.description,
    defaultOgImage: context.settings.default_og_image_url,
    siteName: SITE_NAME,
    image: input.image,
    overrides: withPageCopy(context.settings),
  })
}

/** Everything the Restaurant node needs, with store_settings as the fallback. */
export function restaurantInput(
  context: { settings: MarketingSettings; store: StoreBasics; siteUrl: string },
): RestaurantInput {
  const { settings, store, siteUrl } = context
  return {
    siteUrl,
    name: SITE_NAME,
    legalName: settings.legal_name,
    streetAddress: settings.street_address ?? store.store_address,
    addressLocality: settings.address_locality,
    addressRegion: settings.address_region,
    postalCode: settings.postal_code,
    addressCountry: settings.address_country,
    phone: settings.phone ?? store.contact_phone,
    email: settings.email ?? store.contact_email,
    priceRange: settings.price_range,
    servesCuisine: settings.serves_cuisine,
    menuPath: settings.menu_path,
    hours: store.business_hours,
    imageUrl: settings.default_og_image_url ?? customBrandLogo(store.logo_url),
    logoUrl: brandLogo(store.logo_url),
    sameAs: settings.same_as,
    areaServed: splitList(settings.service_areas),
    latitude: settings.latitude,
    longitude: settings.longitude,
  }
}

/** The site-wide Restaurant node, used by the root layout and by pages. */
export function restaurantSchema(
  context: { settings: MarketingSettings; store: StoreBasics; siteUrl: string },
) {
  return buildRestaurantSchema(restaurantInput(context))
}

export const RESTAURANT_ID = (siteUrl: string) => `${siteUrl}/#restaurant`

export { absoluteUrl }
