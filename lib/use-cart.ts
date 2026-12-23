'use client'

import { useEffect, useState } from 'react'
import { addToLines, type CartEntryLike, type LineOptions } from './cart-lines'
import { addDealLine, type DealLine } from '@/components/Cart/deal-lines'

export const CART_KEY = 'cart'
/** Lines queued by other pages (/deals, /order/customize) for /order to merge on load. */
export const PENDING_KEY = 'pendingCartEntries'
/** A promo code handed to /checkout by the offers tab, so nobody retypes a voucher. */
export const PROMO_PREFILL_KEY = 'checkoutPromoCode'
/** Deals in the cart, for checkout display only. `pendingCart` is what gets charged. */
export const PENDING_DEALS_KEY = 'pendingDeals'
/** Fired whenever useCart saves, so the header badge follows the page's cart. */
export const CART_CHANGED_EVENT = 'ct:cart-changed'

/** Fired when an order is paid for: whichever page holds the cart must let go of it. */
export const CART_SPENT_EVENT = 'ct:cart-spent'

export type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

function readJson<T>(storage: StorageLike, key: string): T | null {
  try {
    const raw = storage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}

export function saveCart(storage: StorageLike, cart: Record<string, CartEntryLike>): void {
  try {
    storage.setItem(CART_KEY, JSON.stringify(cart))
  } catch {
    // quota or disabled storage: the cart still works in memory
  }
}

/** Saved cart plus any queued lines. Consumes the queue and saves the merge first, so a second load sees it. */
export function loadCart<E extends CartEntryLike>(storage: StorageLike): Record<string, E> {
  const cart: Record<string, E> = { ...(readJson<Record<string, E>>(storage, CART_KEY) ?? {}) }
  const pending = readJson<Record<string, E>>(storage, PENDING_KEY)
  if (pending) {
    for (const [key, entry] of Object.entries(pending)) {
      cart[key] = cart[key] ? { ...cart[key], qty: cart[key].qty + entry.qty } : entry
    }
    saveCart(storage, cart)
    try {
      storage.removeItem(PENDING_KEY)
    } catch {
      // blocked storage: nothing to clear
    }
  }
  return cart
}

/** Queue one line for /order to pick up on its next load. */
export function queueCartLine(storage: StorageLike, itemId: string, entry: LineOptions, qty: number): void {
  const pending = readJson<Record<string, CartEntryLike>>(storage, PENDING_KEY) ?? {}
  try {
    storage.setItem(PENDING_KEY, JSON.stringify(addToLines(pending, itemId, entry, qty)))
  } catch {
    // blocked or full storage: the line can't be queued
  }
}

/** Queue a whole deal as one line. */
export function queueDealLine(storage: StorageLike, line: DealLine): void {
  const pending = readJson<Record<string, CartEntryLike>>(storage, PENDING_KEY) ?? {}
  try {
    storage.setItem(PENDING_KEY, JSON.stringify(addDealLine(pending, line)))
  } catch {
    // blocked or full storage: the line can't be queued
  }
}

/**
 * Cart state persisted to sessionStorage. It starts empty and loads after mount, so the
 * server render and the first client render match (no hydration mismatch). Saving waits
 * for that load, so the empty first render never overwrites the stored cart.
 */
export function useCart<E extends CartEntryLike>() {
  const [cart, setCart] = useState<Record<string, E>>({})
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    // The stored cart lives in sessionStorage, which the server render cannot see, so it
    // has to arrive after mount: an initial-state read would mismatch hydration. This is
    // the one place that exception applies (react-hooks/set-state-in-effect).
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setCart(loadCart<E>(sessionStorage))
    } catch {
      // touching sessionStorage throws when site data is blocked: start empty
    }
    setLoaded(true)
  }, [])

  // A page kept in memory (an open menu, or one the back button brings back whole) would
  // otherwise hold on to a cart that has since been paid for, and save it again.
  useEffect(() => {
    const empty = () => setCart({})
    const reread = (e: PageTransitionEvent) => {
      if (!e.persisted) return
      try { setCart(loadCart<E>(sessionStorage)) } catch { /* blocked storage: keep the cart in memory */ }
    }
    window.addEventListener(CART_SPENT_EVENT, empty)
    window.addEventListener('pageshow', reread)
    return () => {
      window.removeEventListener(CART_SPENT_EVENT, empty)
      window.removeEventListener('pageshow', reread)
    }
  }, [])

  useEffect(() => {
    if (!loaded) return
    try {
      saveCart(sessionStorage, cart)
    } catch {
      // blocked storage: the cart still works in memory
    }
    window.dispatchEvent(new Event(CART_CHANGED_EVENT))
  }, [cart, loaded])

  return [cart, setCart] as const
}
