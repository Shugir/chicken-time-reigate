'use client'

import { useEffect, useRef } from 'react'
import { usePathname } from 'next/navigation'
import { CART_CHANGED_EVENT, CART_KEY } from '@/lib/use-cart'
import { cartQuantity, qtyIncreased, retryUntil, trackEvent } from '@/lib/marketing/pixel-events'

function storedCartQuantity(): number {
  try {
    return cartQuantity(window.sessionStorage.getItem(CART_KEY))
  } catch {
    return 0
  }
}

/**
 * Read-only listeners for SPA page views, AddToCart and InitiateCheckout.
 * trackEvent drops everything without consent, so this can mount before the
 * visitor chooses. It never writes cart or checkout state.
 */
export function PixelEventListeners() {
  const pathname = usePathname()
  const lastPath = useRef<string | null>(null)

  // The loaders send the first PageView themselves; later client navigations come from here.
  // Comparing paths (not a first-run flag) keeps a re-run effect from double-firing.
  useEffect(() => {
    if (lastPath.current === pathname) return
    const isFirst = lastPath.current === null
    lastPath.current = pathname
    if (!isFirst) trackEvent('PageView')
  }, [pathname])

  // Once per visit to /checkout. A full load straight to /checkout can beat the
  // tracker scripts, so retry briefly until one receives it; leaving cancels.
  useEffect(() => {
    if (pathname !== '/checkout') return
    return retryUntil(() => trackEvent('InitiateCheckout'))
  }, [pathname])

  useEffect(() => {
    let previous = storedCartQuantity()
    const onCartChanged = () => {
      const next = storedCartQuantity()
      if (qtyIncreased(previous, next)) trackEvent('AddToCart')
      previous = next
    }
    window.addEventListener(CART_CHANGED_EVENT, onCartChanged)
    return () => window.removeEventListener(CART_CHANGED_EVENT, onCartChanged)
  }, [])

  return null
}
