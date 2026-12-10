/**
 * Ad-pixel events (GA4, Meta, TikTok), fired only with stored consent.
 *
 * Read-only by design: nothing here touches cart or checkout state, and every
 * call into a third-party global is wrapped so a blocked or broken script can
 * never break the page. Events raised before consent are dropped, not queued.
 */

const CONSENT_KEY = 'ct-consent-v1'
const PURCHASE_KEY_PREFIX = 'ct-px-purchase-'

export type PixelEventName = 'PageView' | 'AddToCart' | 'InitiateCheckout' | 'Purchase'

export interface PixelEventData {
  /** GBP, in pounds. */
  value?: number
  transactionId?: string
}

type Fn = (...args: unknown[]) => void

interface PixelWindow {
  localStorage?: Pick<Storage, 'getItem' | 'setItem'>
  gtag?: Fn
  fbq?: Fn
  ttq?: { page?: Fn; track?: Fn }
}

const GA4_NAMES: Record<PixelEventName, string> = {
  PageView:         'page_view',
  AddToCart:        'add_to_cart',
  InitiateCheckout: 'begin_checkout',
  Purchase:         'purchase',
}

const TIKTOK_NAMES: Record<Exclude<PixelEventName, 'PageView'>, string> = {
  AddToCart:        'AddToCart',
  InitiateCheckout: 'InitiateCheckout',
  Purchase:         'CompletePayment',
}

function pixelWindow(): PixelWindow | null {
  return typeof window === 'undefined' ? null : (window as unknown as PixelWindow)
}

function safely(call: () => void) {
  try {
    call()
  } catch {
    // A blocked or broken tracker must never surface to the customer.
  }
}

/** True only when this browser stored "Accept All". */
export function hasTrackingConsent(): boolean {
  try {
    return pixelWindow()?.localStorage?.getItem(CONSENT_KEY) === 'granted'
  } catch {
    return false
  }
}

export function trackEvent(name: PixelEventName, data: PixelEventData = {}): void {
  if (!hasTrackingConsent()) return
  const w = pixelWindow()
  if (!w) return

  if (name === 'PageView') {
    safely(() => w.gtag?.('event', 'page_view'))
    safely(() => w.fbq?.('track', 'PageView'))
    safely(() => w.ttq?.page?.())
    return
  }

  const money: { currency: 'GBP'; value?: number } = { currency: 'GBP' }
  if (typeof data.value === 'number' && Number.isFinite(data.value)) money.value = data.value

  const ga4Params = name === 'Purchase' && data.transactionId
    ? { ...money, transaction_id: data.transactionId }
    : money

  safely(() => w.gtag?.('event', GA4_NAMES[name], ga4Params))
  safely(() => w.fbq?.('track', name, money))
  safely(() => w.ttq?.track?.(TIKTOK_NAMES[name], money))
}

/** Per-page fallback for when localStorage is blocked. */
const firedThisPage = new Set<string>()

/**
 * Fires Purchase once per order: localStorage survives reloads and revisits of
 * the confirmation link; the module Set covers a browser with storage blocked.
 * Without consent nothing is fired or marked. Returns whether it fired.
 */
export function firePurchaseOnce(orderId: string, value: number, ref: string): boolean {
  if (!hasTrackingConsent() || firedThisPage.has(orderId)) return false
  firedThisPage.add(orderId)

  const key = PURCHASE_KEY_PREFIX + orderId
  try {
    const storage = pixelWindow()?.localStorage
    if (storage?.getItem(key)) return false
    storage?.setItem(key, '1')
  } catch {
    // Storage blocked: the Set above still limits this to one per page.
  }

  trackEvent('Purchase', { value, transactionId: ref })
  return true
}

/** Total quantity in a raw sessionStorage `cart` value; anything malformed counts as 0. */
export function cartQuantity(raw: string | null): number {
  if (!raw) return 0
  try {
    const cart: unknown = JSON.parse(raw)
    if (!cart || typeof cart !== 'object' || Array.isArray(cart)) return 0
    let total = 0
    for (const line of Object.values(cart as Record<string, unknown>)) {
      const qty = (line as { qty?: unknown } | null)?.qty
      if (typeof qty === 'number' && Number.isFinite(qty) && qty > 0) total += qty
    }
    return total
  } catch {
    return 0
  }
}

export const qtyIncreased = (previous: number, next: number) => next > previous

export interface UrlSnapshot {
  path: string
  search: string
}

const hasSessionId = (search: string) => new URLSearchParams(search).has('session_id')

/**
 * True when this page is a Stripe return. The track page strips `session_id`
 * once it confirms payment, so the URL captured at document load counts too,
 * but only for the same path (an SPA visit to another order must not match).
 */
export function isPaidReturn(landing: UrlSnapshot | null, current: UrlSnapshot): boolean {
  if (hasSessionId(current.search)) return true
  return landing !== null && landing.path === current.path && hasSessionId(landing.search)
}
