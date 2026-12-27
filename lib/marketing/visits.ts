// The first-party visitor counter: what a page view may contain, and who is not counted.
// Pure apart from the hash. The counting itself is record_page_view in the database.

import { createHmac } from 'node:crypto'

/** Page groups that are counted by name. Anything else is '/other', so no order number or token is ever kept. */
const PAGES = new Set([
  'about', 'account', 'allergens', 'c', 'checkout', 'contact', 'cookies', 'deals', 'order', 'privacy',
  'refund-policy', 'reset-password', 'sign-in', 'sign-up', 'terms', 'track',
])
const NOT_PUBLIC = new Set(['admin', 'kitchen', 'driver', 'ops', 'api', 'maintenance', 'unsubscribe'])

/** The page to count for an address, or null when it is not a public page. */
export function visitPage(pathname: unknown): string | null {
  if (typeof pathname !== 'string' || !pathname.startsWith('/') || pathname.length > 500) return null
  const first = pathname.slice(1).split(/[/?#]/)[0].toLowerCase()
  if (NOT_PUBLIC.has(first)) return null
  return first === '' ? '/' : PAGES.has(first) ? `/${first}` : '/other'
}

const BOT = /bot|crawl|spider|slurp|preview|headless|lighthouse|pagespeed|monitor|scrap|fetch|curl|wget|python|axios|http-client|facebookexternalhit|embed/i
export const isBot = (userAgent: string | null) => !userAgent || BOT.test(userAgent)

/**
 * Keyed hashes standing in for a visitor and their network. The address and browser go no
 * further than this function: the database adds its own daily random salt and forgets it.
 */
export function visitKeys(ip: string, userAgent: string, secret: string): { visitor: string; network: string } {
  const hash = (text: string) => createHmac('sha256', secret).update(text).digest('hex')
  return { visitor: hash(`visitor\n${ip}\n${userAgent}`), network: hash(`network\n${ip}`) }
}
