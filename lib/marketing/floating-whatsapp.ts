/**
 * Where the floating WhatsApp button may appear. Kept apart from lib/marketing/public.ts
 * so the client component does not pull the QR library in through campaign.ts.
 */

/** Back office, standalone and payment/confirmation screens: never show the button. */
const HIDDEN_PREFIXES = ['/admin', '/kitchen', '/dispatch', '/driver', '/maintenance', '/checkout', '/track']

const matches = (pathname: string, prefix: string) => pathname === prefix || pathname.startsWith(`${prefix}/`)

export function shouldShowFloatingWhatsApp(pathname: string | null): boolean {
  if (!pathname) return false
  return !HIDDEN_PREFIXES.some((p) => matches(pathname, p))
}

/**
 * Pages that pin a full-width Add bar to the bottom below lg: the two deal builders
 * (which also lift the cart pill above the bar) and the item customize page.
 */
export function hasFixedBottomBarPath(pathname: string | null): boolean {
  return !!pathname && /^\/(deals|order\/deal|order\/customize)\/[^/]+$/.test(pathname)
}

/**
 * How far the button must rise to clear page-specific fixed UI:
 * - 'bottom-bar': a mobile Add bar (and lifted cart pill), see hasFixedBottomBarPath
 * - 'deals-list': /deals has its own back-to-top button at bottom-24 below sm (DealBrowser)
 * - 'none': only ScrollToTop and the centred cart pill, cleared by the default offset
 */
export type FloatingWhatsAppLift = 'bottom-bar' | 'deals-list' | 'none'

export function floatingWhatsAppLift(pathname: string | null): FloatingWhatsAppLift {
  if (hasFixedBottomBarPath(pathname)) return 'bottom-bar'
  if (pathname === '/deals') return 'deals-list'
  return 'none'
}
