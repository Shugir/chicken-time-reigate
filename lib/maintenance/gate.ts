/**
 * Maintenance Mode routing decision.
 *
 * Pure on purpose: `proxy.ts` gathers the facts (settings row, who is signed in,
 * whether they are staff) and this module decides what to do with them. Keeping the
 * decision free of Next and Supabase means every branch is unit-tested without a
 * running server, which matters because the failure mode of this gate is taking the
 * whole site down for customers.
 */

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
]

const ALWAYS_ALLOWED_EXACT = new Set([
  '/maintenance',
  '/sign-in',
  '/favicon.ico',
  '/robots.txt',
  '/sitemap.xml',
])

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
