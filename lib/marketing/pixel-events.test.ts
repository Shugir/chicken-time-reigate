import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  cartQuantity,
  firePurchaseOnce,
  hasTrackingConsent,
  isPaidReturn,
  qtyIncreased,
  trackEvent,
} from './pixel-events'

function memoryStorage(seed: Record<string, string> = {}) {
  const data = new Map(Object.entries(seed))
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
    data,
  }
}

function fakeWindow(consent: string | null) {
  const localStorage = memoryStorage(consent ? { 'ct-consent-v1': consent } : {})
  const ttq = { page: vi.fn(), track: vi.fn() }
  const win = { localStorage, gtag: vi.fn(), fbq: vi.fn(), ttq }
  vi.stubGlobal('window', win)
  return win
}

afterEach(() => vi.unstubAllGlobals())

describe('hasTrackingConsent', () => {
  it('is true only for a stored "granted"', () => {
    fakeWindow('granted')
    expect(hasTrackingConsent()).toBe(true)
    fakeWindow('denied')
    expect(hasTrackingConsent()).toBe(false)
    fakeWindow(null)
    expect(hasTrackingConsent()).toBe(false)
  })

  it('is false on the server and when storage throws', () => {
    expect(hasTrackingConsent()).toBe(false)
    vi.stubGlobal('window', { get localStorage() { throw new Error('blocked') } })
    expect(hasTrackingConsent()).toBe(false)
  })
})

describe('trackEvent without consent', () => {
  it('touches no tracking global', () => {
    for (const consent of [null, 'denied']) {
      const w = fakeWindow(consent)
      trackEvent('PageView')
      trackEvent('AddToCart')
      trackEvent('InitiateCheckout')
      trackEvent('Purchase', { value: 12.5, transactionId: 'abc' })
      expect(w.gtag).not.toHaveBeenCalled()
      expect(w.fbq).not.toHaveBeenCalled()
      expect(w.ttq.page).not.toHaveBeenCalled()
      expect(w.ttq.track).not.toHaveBeenCalled()
    }
  })
})

describe('trackEvent with consent', () => {
  it('maps PageView', () => {
    const w = fakeWindow('granted')
    trackEvent('PageView')
    expect(w.gtag).toHaveBeenCalledWith('event', 'page_view')
    expect(w.fbq).toHaveBeenCalledWith('track', 'PageView')
    expect(w.ttq.page).toHaveBeenCalled()
  })

  it('maps AddToCart and InitiateCheckout to each network name', () => {
    const w = fakeWindow('granted')
    trackEvent('AddToCart')
    trackEvent('InitiateCheckout')
    expect(w.gtag).toHaveBeenCalledWith('event', 'add_to_cart', { currency: 'GBP' })
    expect(w.gtag).toHaveBeenCalledWith('event', 'begin_checkout', { currency: 'GBP' })
    expect(w.fbq).toHaveBeenCalledWith('track', 'AddToCart', { currency: 'GBP' })
    expect(w.fbq).toHaveBeenCalledWith('track', 'InitiateCheckout', { currency: 'GBP' })
    expect(w.ttq.track).toHaveBeenCalledWith('AddToCart', { currency: 'GBP' })
    expect(w.ttq.track).toHaveBeenCalledWith('InitiateCheckout', { currency: 'GBP' })
  })

  it('maps Purchase with GBP value and the transaction id', () => {
    const w = fakeWindow('granted')
    trackEvent('Purchase', { value: 23.4, transactionId: 'order-1' })
    expect(w.gtag).toHaveBeenCalledWith('event', 'purchase', { currency: 'GBP', value: 23.4, transaction_id: 'order-1' })
    expect(w.fbq).toHaveBeenCalledWith('track', 'Purchase', { currency: 'GBP', value: 23.4 })
    expect(w.ttq.track).toHaveBeenCalledWith('CompletePayment', { currency: 'GBP', value: 23.4 })
  })

  it('skips networks whose script is absent', () => {
    vi.stubGlobal('window', { localStorage: memoryStorage({ 'ct-consent-v1': 'granted' }) })
    expect(() => trackEvent('Purchase', { value: 1, transactionId: 'x' })).not.toThrow()
  })

  it('swallows a throwing global and still calls the others', () => {
    const w = fakeWindow('granted')
    w.gtag.mockImplementation(() => { throw new Error('blocked by extension') })
    expect(() => trackEvent('AddToCart')).not.toThrow()
    expect(w.fbq).toHaveBeenCalled()
    expect(w.ttq.track).toHaveBeenCalled()
  })
})

describe('firePurchaseOnce', () => {
  beforeEach(() => vi.unstubAllGlobals())

  it('fires once per order across calls, marking localStorage', () => {
    const w = fakeWindow('granted')
    expect(firePurchaseOnce('o-1', 10, 'o-1')).toBe(true)
    expect(firePurchaseOnce('o-1', 10, 'o-1')).toBe(false)
    expect(w.fbq).toHaveBeenCalledTimes(1)
    expect(w.localStorage.data.get('ct-px-purchase-o-1')).toBe('1')
  })

  it('does not refire when storage already holds the marker (reload)', () => {
    const w = fakeWindow('granted')
    w.localStorage.setItem('ct-px-purchase-o-2', '1')
    expect(firePurchaseOnce('o-2', 10, 'o-2')).toBe(false)
    expect(w.fbq).not.toHaveBeenCalled()
  })

  it('still fires at most once per page when storage throws', () => {
    const fbq = vi.fn()
    // Consent reads succeed; the purchase marker can be neither read nor written.
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (k: string) => (k === 'ct-consent-v1' ? 'granted' : (() => { throw new Error('blocked') })()),
        setItem: () => { throw new Error('blocked') },
      },
      fbq,
    })
    expect(firePurchaseOnce('o-3', 5, 'o-3')).toBe(true)
    expect(firePurchaseOnce('o-3', 5, 'o-3')).toBe(false)
    expect(fbq).toHaveBeenCalledTimes(1)
  })

  it('does nothing and marks nothing without consent', () => {
    const w = fakeWindow(null)
    expect(firePurchaseOnce('o-4', 5, 'o-4')).toBe(false)
    expect(w.localStorage.data.has('ct-px-purchase-o-4')).toBe(false)
    expect(w.fbq).not.toHaveBeenCalled()
  })
})

describe('AddToCart quantity detector', () => {
  it('sums qty across cart lines', () => {
    expect(cartQuantity(JSON.stringify({ a: { qty: 2 }, 'b#x': { qty: 1 } }))).toBe(3)
  })

  it('treats missing, corrupt or odd data as zero', () => {
    expect(cartQuantity(null)).toBe(0)
    expect(cartQuantity('{not json')).toBe(0)
    expect(cartQuantity('[1,2]')).toBe(0)
    expect(cartQuantity(JSON.stringify({ a: { qty: 'x' }, b: null, c: { qty: 2 } }))).toBe(2)
  })

  it('reports an increase only', () => {
    expect(qtyIncreased(2, 3)).toBe(true)
    expect(qtyIncreased(3, 3)).toBe(false)
    expect(qtyIncreased(3, 1)).toBe(false)
  })
})

describe('isPaidReturn', () => {
  const current = { path: '/track/o-1', search: '' }

  it('is true when the current URL carries session_id', () => {
    expect(isPaidReturn(null, { path: '/track/o-1', search: '?session_id=cs_1' })).toBe(true)
  })

  it('remembers the landing session_id after the page strips it', () => {
    expect(isPaidReturn({ path: '/track/o-1', search: '?session_id=cs_1' }, current)).toBe(true)
  })

  it('ignores a landing on another path, and a plain visit', () => {
    expect(isPaidReturn({ path: '/track/o-2', search: '?session_id=cs_1' }, current)).toBe(false)
    expect(isPaidReturn({ path: '/track/o-1', search: '' }, current)).toBe(false)
    expect(isPaidReturn(null, current)).toBe(false)
  })
})
