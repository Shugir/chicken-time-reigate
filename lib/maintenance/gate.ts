/**
 * Maintenance Mode routing decision.
 *
 * Pure on purpose: `proxy.ts` gathers the facts (settings row, who is signed in,
 * whether they are staff) and this module decides what to do with them. Keeping the
 * decision free of Next and Supabase means every branch is unit-tested without a
 * running server, which matters because the failure mode of this gate is taking the
 * whole site down for customers.
 */

import { PWA_PUBLIC_PATHS } from '@/lib/pwa/apps'

export type MaintenanceGateInput = {
  /** Pathname only, e.g. `/deals`, `/api/checkout`. Query string is passed separately. */
  pathname: string
  /** Raw query string as it arrived, WITHOUT the leading `?`. */
  search: string
  /** `store_settings.maintenance_mode`. */
  maintenanceOn: boolean
  /** A signed-in user reached the request (any role). */
  signedIn: boolean
  /** That signed-in user has a staff_permissions row — an owner or staff member. */
  isStaff: boolean
}

export type MaintenanceGateDecision =
  /** Let the request through untouched. */
  | { type: 'allow' }
  /** Send the visitor elsewhere; the store is open and `/maintenance` is not a real page for them. */
  | { type: 'redirect'; to: string }
  /** Show the maintenance page in place of the requested route, with a 503. */
  | { type: 'rewrite' }
  /** Refuse the request outright (checkout while closed). */
  | { type: 'reject'; status: number; body: { error: string; message: string } }

/**
 * Paths that must work while the shop is closed, otherwise staff cannot get back in,
 * Stripe cannot confirm an in-flight payment, and the maintenance page cannot load it
 * own settings. Prefixes carry a trailing slash so `/api/auth` never swallows `/api/authentic`.
 */
const ALWAYS_ALLOWED_PREFIXES = [
  '/api/auth/',
  '/api/webhook',
  '/api/store-settings',
  '/auth/',
  '/_next/',
  // Campaign share cards: WhatsApp, Facebook and X crawlers must always read the card.
  '/c/',
]

const ALWAYS_ALLOWED_EXACT = new Set([
  '/maintenance',
  '/sign-in',
  '/forgot-password',
  '/reset-password',
  '/favicon.ico',
  '/api/brand-icon',
  // Opting out of marketing must work even while the shop is closed.
  '/unsubscribe',
  '/api/unsubscribe',
  '/robots.txt',
  '/sitemap.xml',
  // Installable apps: manifests, icons, the service worker and its offline page. A
  // browser fetches these without a session and must always get them.
  ...PWA_PUBLIC_PATHS,
])

/**
 * Public PWA plumbing, including the manifests that live under /admin, /ops and
 * /driver: never redirected to sign-in, never gated.
 */
export function isPwaPublicPath(pathname: string): boolean {
  return PWA_PUBLIC_PATHS.includes(pathname)
}

/** Assets and metadata that browsers and crawlers fetch without a session. */
const STATIC_ASSET = /\.(?:css|js|mjs|map|json|txt|xml|png|jpe?g|gif|svg|webp|avif|ico|woff2?|ttf|otf|eot|mp4|webm)$/i

/** Where a customer-facing checkout submission is refused while the shop is closed. */
const CHECKOUT_PATH = '/api/checkout'

const MAINTENANCE_PAGE = '/maintenance'
const HOME = '/'

const MAINTENANCE_BODY = {
  error: 'maintenance_mode',
  message: 'Store is currently under maintenance.',
} as const

export function isAlwaysAllowed(pathname: string): boolean {
  if (ALWAYS_ALLOWED_EXACT.has(pathname)) return true
  // Exact or a path segment further down, so `/api/auth` and `/api/auth/callback` pass but
  // `/api/authornot` does not.
  if (ALWAYS_ALLOWED_PREFIXES.some((prefix) => {
    const base = prefix.slice(0, -1)
    return pathname === base || pathname.startsWith(prefix)
  })) {
    return true
  }
  return STATIC_ASSET.test(pathname)
}

/** `?preview=1` — the admin-only way to see the maintenance page while the shop is open. */
export function isPreview(search: string): boolean {
  return new URLSearchParams(search).get('preview') === '1'
}

/**
 * Which routes the proxy spends a Supabase call on even when no session cookie is
 * present.
 *
 * Kept in step with PROTECTED_PREFIXES in proxy.ts: every one of these either needs a
 * signed-in user before it can render, or is a closed-shop surface the maintenance gate
 * has to be able to redirect. `/maintenance` is included because a signed-in staff
 * member visiting it with ?preview=1 must be recognised as staff.
 */
const SESSION_SENSITIVE_PREFIXES = ['/admin', '/kitchen', '/account', '/driver', '/ops']

export function needsIdentityLookup(pathname: string): boolean {
  if (pathname === MAINTENANCE_PAGE) return true
  if (isPwaPublicPath(pathname)) return false
  return SESSION_SENSITIVE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  )
}

/**
 * May the proxy skip `auth.getUser()` for this request?
 *
 * Only when all three hold, so the fast path can never add a permission check that
 * did not already exist:
 *  - the shop is open (a closed shop runs the full staff-bypass decision),
 *  - the route is not one that needs an identity to render or to redirect,
 *  - the browser sent no Supabase session cookie at all.
 *
 * The last condition matters: `createServerClient` sets `autoRefreshToken: false`, so
 * `getUser()` is the only thing that refreshes an expiring token during SSR. Skipping it
 * for a request that *has* a session would let a signed-in customer's token lapse.
 */
export function canSkipIdentityLookup(options: {
  pathname: string
  maintenanceOn: boolean
  hasSessionCookie: boolean
}): boolean {
  const { pathname, maintenanceOn, hasSessionCookie } = options
  if (maintenanceOn) return false
  if (hasSessionCookie) return false
  return !needsIdentityLookup(pathname)
}

/**
 * Does the request carry a Supabase auth cookie?
 *
 * `@supabase/ssr` stores the session under `<storageKey>` and splits large tokens into
 * `<storageKey>.0`, `<storageKey>.1`, …, where the default storageKey is
 * `sb-<projectRef>-auth-token`. Matching on the `sb-` prefix and the `-auth-token`
 * suffix covers the unsplit and chunked shapes without hard-coding the project ref.
 */
export function hasSupabaseSessionCookie(
  cookies: readonly { name: string }[],
): boolean {
  return cookies.some(
    (cookie) => cookie.name.startsWith('sb-') && cookie.name.includes('-auth-token'),
  )
}

export function decideMaintenanceAccess(input: MaintenanceGateInput): MaintenanceGateDecision {
  const { pathname, search, maintenanceOn, signedIn, isStaff } = input

  // --- Shop open -----------------------------------------------------------
  // Nothing changes for anyone except a stray visit to the maintenance page, which is
  // not part of the live site. Staff can still open it to preview their message.
  if (!maintenanceOn) {
    if (pathname === MAINTENANCE_PAGE) {
      return isStaff && isPreview(search) ? { type: 'allow' } : { type: 'redirect', to: HOME }
    }
    return { type: 'allow' }
  }

  // --- Shop closed ---------------------------------------------------------
  // Admin bypass first: any staff member keeps the whole site, so they can test the
  // storefront before reopening. This is checked before the allow-list only so that a
  // staff member visiting /maintenance without ?preview keeps the page rather than
  // being bounced home.
  if (signedIn && isStaff) {
    if (pathname === MAINTENANCE_PAGE && !isPreview(search)) {
      return { type: 'rewrite' }
    }
    return { type: 'allow' }
  }

  if (isAlwaysAllowed(pathname)) return { type: 'allow' }

  // An already-open checkout tab must not be able to submit while the shop is closed.
  if (pathname === CHECKOUT_PATH) {
    return { type: 'reject', status: 503, body: { ...MAINTENANCE_BODY } }
  }

  return { type: 'rewrite' }
}

/** Headers attached to the rewritten 503. `no-store` keeps the toggle instant. */
export const MAINTENANCE_HEADERS: Readonly<Record<string, string>> = {
  'Retry-After': '3600',
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
}

export const MAINTENANCE_STATUS = 503
export const MAINTENANCE_PATH = MAINTENANCE_PAGE
export const DEFAULT_MAINTENANCE_MESSAGE =
  "We're making a few quick improvements behind the scenes. Please check back shortly."
