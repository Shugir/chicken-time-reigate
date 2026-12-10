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
 * The deal builders pin an Add bar to the bottom on small screens and lift the cart
 * pill above it (CartPill `lifted`), so the button must sit higher there.
 */
export function isDealBuilderPath(pathname: string | null): boolean {
  return !!pathname && /^\/(deals|order\/deal)\/[^/]+$/.test(pathname)
}
