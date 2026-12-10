/**
 * JSON-LD builders.
 *
 * Every builder returns `null` when it has nothing meaningful to say, so the
 * caller can skip a schema type entirely instead of shipping an empty node that
 * Google flags as invalid. `combineGraph` then folds whatever survived into one
 * `@graph` document, which is what a page renders.
 *
 * Pure functions: no Supabase, no Next, no Date.now. That is what makes them
 * testable and what keeps the storefront schema in sync with live data.
 */

import { absoluteUrl } from './site-config'
import { DAYS, type BusinessHours } from '../store-status'
import type { FaqItem } from '../marketing-settings'

const SCHEMA = 'https://schema.org'

type Node = Record<string, unknown>

const CAPITALISED_DAY: Record<string, string> = {
  monday: 'Monday', tuesday: 'Tuesday', wednesday: 'Wednesday', thursday: 'Thursday',
  friday: 'Friday', saturday: 'Saturday', sunday: 'Sunday',
}

/** Strips null, undefined and empty strings so optional fields never emit as "". */
function compact(node: Node): Node {
  return Object.fromEntries(
    Object.entries(node).filter(([, v]) => {
      if (v === null || v === undefined) return false
      if (typeof v === 'string') return v.trim() !== ''
      if (Array.isArray(v)) return v.length > 0
      return true
    }),
  )
}

const money = (n: number): string => n.toFixed(2)

// ---------------------------------------------------------------------------
// Restaurant
// ---------------------------------------------------------------------------

export interface RestaurantInput {
  siteUrl:        string
  name:           string
  legalName?:     string | null
  streetAddress?: string | null
  addressLocality?: string | null
  addressRegion?: string | null
  postalCode?:    string | null
  addressCountry?: string | null
  phone?:         string | null
  email?:         string | null
  priceRange?:    string | null
  servesCuisine?: string[]
  menuPath?:      string | null
  hours?:         BusinessHours | null
  imageUrl?:      string | null
  logoUrl?:       string | null
  sameAs?:        string[]
  areaServed?:    string[]
  latitude?:      number | null
  longitude?:     number | null
}

/** Opening hours as schema.org needs them; disabled days are dropped. */
export function toOpeningHours(hours: BusinessHours | null | undefined) {
  if (!hours) return undefined
  const specs = DAYS.filter((day) => hours[day]?.enabled).map((day) => ({
    '@type': 'OpeningHoursSpecification',
    dayOfWeek: CAPITALISED_DAY[day],
    opens: hours[day].open,
    closes: hours[day].close,
  }))
  return specs.length > 0 ? specs : undefined
}

export function buildRestaurantSchema(input: RestaurantInput): Node {
  const address = compact({
    '@type': 'PostalAddress',
    streetAddress:   input.streetAddress,
    addressLocality: input.addressLocality,
    addressRegion:   input.addressRegion,
    postalCode:      input.postalCode,
    addressCountry:  input.addressCountry,
  })

  const geo = input.latitude != null && input.longitude != null
    ? { '@type': 'GeoCoordinates', latitude: input.latitude, longitude: input.longitude }
    : undefined

  const menuPath = input.menuPath?.trim()

  return compact({
    '@context': SCHEMA,
    '@type': 'FastFoodRestaurant',
    '@id': `${input.siteUrl}/#restaurant`,
    name: input.name,
    legalName: input.legalName,
    url: input.siteUrl,
    address: Object.keys(address).length > 1 ? address : undefined,
    geo,
    telephone: input.phone,
    email: input.email,
    priceRange: input.priceRange,
    servesCuisine: input.servesCuisine,
    hasMenu: menuPath ? absoluteUrl(menuPath, input.siteUrl) : undefined,
    image: input.imageUrl ? absoluteUrl(input.imageUrl, input.siteUrl) : undefined,
    logo: input.logoUrl ? absoluteUrl(input.logoUrl, input.siteUrl) : undefined,
    areaServed: input.areaServed?.map((name) => ({ '@type': 'Place', name })),
    openingHoursSpecification: toOpeningHours(input.hours),
    sameAs: input.sameAs,
  })
}

// ---------------------------------------------------------------------------
// Offers (deals)
// ---------------------------------------------------------------------------

export interface DealSchemaInput {
  name:        string
  price:       number | null
  description: string | null
  url:         string
  image:       string | null
}

export interface OfferCatalogInput {
  siteUrl: string
  deals:   DealSchemaInput[]
}

export function buildOfferCatalog(input: OfferCatalogInput): Node | null {
  if (input.deals.length === 0) return null

  const items = input.deals.map((deal) => compact({
    '@type': 'Offer',
    name: deal.name,
    description: deal.description,
    url: absoluteUrl(deal.url, input.siteUrl),
    image: deal.image ? absoluteUrl(deal.image, input.siteUrl) : undefined,
    priceCurrency: 'GBP',
    // A percentage deal has no fixed price; Google rejects "0.00" as a price.
    price: deal.price != null ? money(deal.price) : undefined,
    availability: `${SCHEMA}/InStock`,
  }))

  return compact({
    '@context': SCHEMA,
    '@type': 'OfferCatalog',
    '@id': `${input.siteUrl}/deals#offers`,
    name: 'Deals',
    numberOfItems: items.length,
    itemListElement: items,
  })
}

/** A single deal page. One Offer, not a catalogue. */
export function buildDealOffer(input: {
  siteUrl: string
  name: string
  description: string | null
  price: number | null
  url: string
  image: string | null
  restaurantId: string
}): Node {
  return compact({
    '@context': SCHEMA,
    '@type': 'Offer',
    name: input.name,
    description: input.description,
    url: absoluteUrl(input.url, input.siteUrl),
    image: input.image ? absoluteUrl(input.image, input.siteUrl) : undefined,
    priceCurrency: 'GBP',
    price: input.price != null ? money(input.price) : undefined,
    availability: `${SCHEMA}/InStock`,
    seller: { '@id': input.restaurantId },
  })
}

// ---------------------------------------------------------------------------
// Menu
// ---------------------------------------------------------------------------

export interface MenuItemSchemaInput {
  name:         string
  price:        number
  description:  string | null
  category:     string | null
  available?:   boolean
}

export function buildMenuSchema(input: {
  siteUrl: string
  name:    string
  items:   MenuItemSchemaInput[]
}): Node | null {
  const available = input.items.filter((i) => i.available !== false)
  if (available.length === 0) return null

  const groups = new Map<string, MenuItemSchemaInput[]>()
  for (const item of available) {
    const key = item.category?.trim() || 'Menu'
    const bucket = groups.get(key)
    if (bucket) bucket.push(item)
    else groups.set(key, [item])
  }

  const sections = [...groups.entries()].map(([sectionName, items]) => ({
    '@type': 'MenuSection',
    name: sectionName,
    hasMenuItem: items.map((item) => compact({
      '@type': 'MenuItem',
      name: item.name,
      description: item.description,
      offers: {
        '@type': 'Offer',
        price: money(item.price),
        priceCurrency: 'GBP',
      },
    })),
  }))

  return {
    '@context': SCHEMA,
    '@type': 'Menu',
    '@id': `${input.siteUrl}/order#menu`,
    name: input.name,
    hasMenuSection: sections,
  }
}

// ---------------------------------------------------------------------------
// FAQ
// ---------------------------------------------------------------------------

/**
 * Only call this where the same questions are visibly rendered on the page.
 * Google requires FAQ structured data to match on-page content.
 */
export function buildFaqSchema(items: FaqItem[]): Node | null {
  const valid = items.filter((i) => i.question.trim() && i.answer.trim())
  if (valid.length === 0) return null

  return {
    '@context': SCHEMA,
    '@type': 'FAQPage',
    mainEntity: valid.map((item) => ({
      '@type': 'Question',
      name: item.question.trim(),
      acceptedAnswer: { '@type': 'Answer', text: item.answer.trim() },
    })),
  }
}

// ---------------------------------------------------------------------------
// Breadcrumbs
// ---------------------------------------------------------------------------

export function buildBreadcrumbSchema(input: {
  siteUrl: string
  trail:   Array<{ name: string; path: string }>
}): Node | null {
  if (input.trail.length === 0) return null
  return {
    '@context': SCHEMA,
    '@type': 'BreadcrumbList',
    itemListElement: input.trail.map((crumb, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: crumb.name,
      item: absoluteUrl(crumb.path, input.siteUrl),
    })),
  }
}

// ---------------------------------------------------------------------------
// Assembly
// ---------------------------------------------------------------------------

/** Folds the non-null nodes into one @graph document. */
export function combineGraph(nodes: Array<Node | null | undefined>): Node | null {
  const graph = nodes
    .filter((n): n is Node => !!n)
    .map((node) => {
      // Each node carries its own @context; the graph declares it once.
      const copy: Node = { ...node }
      delete copy['@context']
      return copy
    })
  if (graph.length === 0) return null
  return { '@context': SCHEMA, '@graph': graph }
}

/**
 * Serialises a node for a <script type="application/ld+json"> tag.
 *
 * `</script>` inside any string would close the tag early and let the rest of
 * the JSON execute as markup, so the slash is escaped. U+2028/U+2029 are valid
 * JSON but break a JS parser, so they are escaped too.
 */
export function schemaScript(node: Node): string {
  return JSON.stringify(node)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
}
