/**
 * The one place that decides which brand logo to show.
 *
 * `store_settings.logo_url` (uploaded in /admin/settings) wins everywhere; only when it
 * is empty does a location fall back to its built-in default. Each location keeps its
 * own default artwork (the wide wordmark in the footer, the square mark in the admin
 * sidebar), so an unset logo looks exactly as it always did.
 *
 * Pure: imported by server components, client components, the email builder and tests.
 */

/** The header logo, and the default for any location that does not name its own. */
export const DEFAULT_BRAND_LOGO = '/chicken-time-logo_v1.png'
/** The wide wordmark used by the footer and the auth pages. */
export const DEFAULT_BRAND_WORDMARK = '/LOGOS.png'
/** The square mark: admin sidebar and the default favicon. */
export const DEFAULT_BRAND_MARK = '/Logo_v3-removebg-preview.png'
/** The default favicon / Apple touch icon, served by /api/brand-icon when no logo is set. */
export const DEFAULT_BRAND_ICON = '/brand-icon-default.png'
/** The email header logo: absolute, sized for mail clients. */
export const DEFAULT_EMAIL_LOGO = '/email-logo.png'

export const BRAND_ICON_PATH = '/api/brand-icon'

/** The saved logo, or null when none is set (blank counts as none). */
export function customBrandLogo(logoUrl: string | null | undefined): string | null {
  return logoUrl?.trim() || null
}

/** The logo to render: the saved one, otherwise `fallback`. */
export function brandLogo(logoUrl: string | null | undefined, fallback: string = DEFAULT_BRAND_LOGO): string {
  return customBrandLogo(logoUrl) ?? fallback
}

/**
 * Short, stable fingerprint of the saved logo (FNV-1a). Changes whenever the URL does,
 * and uploads already stamp `?t=<ms>` on the URL, so a re-upload always gets a new one.
 * Used as the favicon `?v=` so browsers drop their cached icon.
 */
export function brandLogoVersion(logoUrl: string | null | undefined): string {
  const url = customBrandLogo(logoUrl)
  if (!url) return 'default'
  let hash = 0x811c9dc5
  for (let i = 0; i < url.length; i++) {
    hash ^= url.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(36)
}

/** The cache-busted favicon URL for the current logo. */
export function brandIconHref(logoUrl: string | null | undefined): string {
  return `${BRAND_ICON_PATH}?v=${brandLogoVersion(logoUrl)}`
}

/** Next metadata `icons` pointing every icon slot at the live logo. */
export function brandIcons(logoUrl: string | null | undefined) {
  const href = brandIconHref(logoUrl)
  return { icon: href, shortcut: href, apple: href }
}

/**
 * Whether /api/brand-icon may fetch this URL server-side. Only Supabase public storage
 * on the project's own origin qualifies, so a tampered `logo_url` can never make the
 * server fetch an arbitrary or internal host.
 */
export function isFetchableLogoUrl(logoUrl: string, supabaseUrl: string | undefined): boolean {
  if (!supabaseUrl) return false
  try {
    const logo = new URL(logoUrl)
    const origin = new URL(supabaseUrl).origin
    return logo.origin === origin && logo.pathname.startsWith('/storage/v1/object/public/') && !logo.username && !logo.password
  } catch {
    return false
  }
}
