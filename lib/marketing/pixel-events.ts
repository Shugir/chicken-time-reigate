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
  dataLayer?: { push: Fn }
  fbq?: Fn
  ttq?: { page?: Fn; track?: Fn }
}

const GA4_NAMES: Record<Exclude<PixelEventName, 'PageView'>, string> = {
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

/** Calls a tracker if its global exists. True when it was present and did not throw. */
function dispatch(present: unknown, call: () => void): boolean {
  if (!present) return false
  try {
    call()
    return true
  } catch {
    // A blocked or broken tracker must never surface to the customer.
    return false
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

/**
 * Sends one event to every tracker whose script is on the page. Returns true
 * when at least one received it, so callers can retry while scripts load.
 *
 * Page views: GA4 and GTM count their own (the config tag, and GA4 enhanced
 * measurement / a GTM history trigger for client navigations), so PageView goes
 * only to Meta (its pushState auto-tracking is switched off in the loader) and
 * TikTok. Each network therefore records every page exactly once.
 *
 * Google: gtag when the GA4 loader defined it, otherwise the GTM dataLayer.
 * Never both, so a site with GA4 and GTM configured does not double-send.
 */
export function trackEvent(name: PixelEventName, data: PixelEventData = {}): boolean {
  if (!hasTrackingConsent()) return false
  const w = pixelWindow()
  if (!w) return false

  if (name === 'PageView') {
    const meta = dispatch(w.fbq, () => w.fbq!('track', 'PageView'))
    const tiktok = dispatch(w.ttq?.page, () => w.ttq!.page!())
    return meta || tiktok
  }

  const money: { currency: 'GBP'; value?: number } = { currency: 'GBP' }
  if (typeof data.value === 'number' && Number.isFinite(data.value)) money.value = data.value

  const googleParams = name === 'Purchase' && data.transactionId
    ? { ...money, transaction_id: data.transactionId }
    : money

  const google = w.gtag
    ? dispatch(w.gtag, () => w.gtag!('event', GA4_NAMES[name], googleParams))
    : dispatch(w.dataLayer?.push, () => {
        w.dataLayer!.push({ ecommerce: null }) // clear the previous ecommerce object, per GA4 guidance
        w.dataLayer!.push({ event: GA4_NAMES[name], ecommerce: googleParams })
      })
  const meta = dispatch(w.fbq, () => w.fbq!('track', name, money))
  const tiktok = dispatch(w.ttq?.track, () => w.ttq!.track!(TIKTOK_NAMES[name], money))
  return google || meta || tiktok
}

/** Per-page fallback for when localStorage is blocked. */
const firedThisPage = new Set<string>()

/**
 * Fires Purchase once per order: localStorage survives reloads and revisits of
 * the confirmation link; the module Set covers a browser with storage blocked.
 * The order is only marked once a tracker actually received the event, so a
 * call made before the scripts load can be retried. Returns whether it fired.
 */
export function firePurchaseOnce(orderId: string, value: number, ref: string): boolean {
  if (firedThisPage.has(orderId)) return false
  const key = PURCHASE_KEY_PREFIX + orderId
  let storage: Pick<Storage, 'getItem' | 'setItem'> | undefined
  try {
    storage = pixelWindow()?.localStorage
    if (storage?.getItem(key)) return false
  } catch {
    storage = undefined // blocked: the Set alone limits this to one per page
  }

  if (!trackEvent('Purchase', { value, transactionId: ref })) return false

  firedThisPage.add(orderId)
  try {
    storage?.setItem(key, '1')
  } catch {
    // Storage blocked: the Set above still limits this to one per page.
  }
  return true
}

/**
 * Tries `attempt` now-ish and then every `intervalMs` until it returns true or
 * `maxMs` passes. Covers the gap on a full page load between a page wanting to
 * send an event and the consent-gated tracker scripts defining their globals.
 * The first try is deferred one tick so an effect that mounts twice (React
 * Strict Mode) and cancels in between sends nothing extra. Returns a cancel.
 */
export function retryUntil(attempt: () => boolean, intervalMs = 500, maxMs = 10_000): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null
  const started = Date.now()
  const run = () => {
    timer = null
    let done = false
    try {
      done = attempt()
    } catch {
      done = false
    }
    if (!done && Date.now() - started + intervalMs <= maxMs) timer = setTimeout(run, intervalMs)
  }
  timer = setTimeout(run, 0)
  return () => {
    if (timer !== null) clearTimeout(timer)
    timer = null
  }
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
