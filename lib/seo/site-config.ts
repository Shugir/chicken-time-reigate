/**
 * One place that knows the site's public origin.
 *
 * Next needs an absolute URL for canonical links, Open Graph, the sitemap and
 * schema @id values. Everything derives from NEXT_PUBLIC_SITE_URL so a single
 * environment change moves all of them.
 */

const FALLBACK = 'http://localhost:3000'

export function getSiteUrl(): string {
  const raw = process.env.NEXT_PUBLIC_SITE_URL?.trim()
  if (!raw) return FALLBACK
  // Trailing slashes would produce "//deals" once a path is joined.
  return raw.replace(/\/+$/, '')
}

/**
 * Turns "/deals" or "deals" into an absolute URL; passes absolute URLs through.
 *
 * Callers that already know the origin (the schema builders receive `siteUrl`
 * as input) pass it in, so a pure builder never silently falls back to
 * localhost while its caller intended a different origin.
 */
export function absoluteUrl(pathOrUrl: string, base?: string): string {
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl
  const origin = (base ?? getSiteUrl()).replace(/\/+$/, '')
  const path = pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`
  return path === '/' ? origin : `${origin}${path}`
}
