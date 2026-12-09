'use client'

import { useEffect, useRef } from 'react'
import { lineUnits } from '@/components/Cart/deal-lines'
import type { Cart } from '@/components/Cart/types'
import { CART_KEY, PENDING_KEY, type StorageLike } from './use-cart'

export { CART_CHANGED_EVENT } from './use-cart'

/** Fired by the header's cart button. A page that owns a cart drawer cancels it and opens its own. */
export const OPEN_CART_EVENT = 'ct:open-cart'

/** Ask the page to open its cart drawer. Returns false when no page drawer took it. */
export function requestOpenCart(): boolean {
  const event = new Event(OPEN_CART_EVENT, { cancelable: true })
  window.dispatchEvent(event)
  return event.defaultPrevented
}

/** Open this page's drawer when the header cart button is pressed. */
export function useOpenCartListener(open: () => void) {
  const openRef = useRef(open)
  useEffect(() => { openRef.current = open })
  useEffect(() => {
    function onOpen(e: Event) {
      e.preventDefault()
      openRef.current()
    }
    window.addEventListener(OPEN_CART_EVENT, onOpen)
    return () => window.removeEventListener(OPEN_CART_EVENT, onOpen)
  }, [])
}

function readCart(storage: StorageLike, key: string): Cart {
  try {
    const raw = storage.getItem(key)
    const parsed = raw ? JSON.parse(raw) : null
    return parsed && typeof parsed === 'object' ? (parsed as Cart) : {}
  } catch {
    return {}
  }
}

/** Units in the saved cart plus lines queued for /order, without consuming the queue. */
export function storedCartCount(storage: StorageLike): number {
  const lines = [...Object.values(readCart(storage, CART_KEY)), ...Object.values(readCart(storage, PENDING_KEY))]
  return lines.reduce((sum, entry) => sum + (entry && entry.qty > 0 ? lineUnits(entry) : 0), 0)
}
