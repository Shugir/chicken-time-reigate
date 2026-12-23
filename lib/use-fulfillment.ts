'use client'

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { effectiveOrderMode, resolveFulfillment, type Fulfillment, type OrderMode } from '@/lib/order-mode'
import { getStoreSettings } from '@/lib/store-settings-client'

const KEY = 'fulfillment_mode'
const CHANGED = 'ct:fulfillment-changed'

/** Used only when sessionStorage is blocked. */
let inMemory: Fulfillment = 'delivery'

function read(): Fulfillment {
  try {
    return sessionStorage.getItem(KEY) === 'pickup' ? 'pickup' : 'delivery'
  } catch {
    return inMemory
  }
}

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGED, onChange)
  return () => window.removeEventListener(CHANGED, onChange)
}

function choose(next: Fulfillment) {
  inMemory = next
  try { sessionStorage.setItem(KEY, next) } catch { /* blocked storage: kept in memory */ }
  window.dispatchEvent(new Event(CHANGED))
}

/**
 * Delivery or Collection, shared by the bar under the header, the cart drawer and checkout.
 * `mode` is null until the shop's settings arrive. A shop offering only one way overrides the
 * customer's choice without forgetting it.
 */
export function useFulfillment() {
  const chosen = useSyncExternalStore(subscribe, read, () => 'delivery' as const)
  const [mode, setMode] = useState<OrderMode | null>(null)

  const load = useCallback((force: boolean) => {
    // Settings that fail to load leave both on offer: the server still refuses a wrong choice.
    getStoreSettings({ force }).then((s) => setMode(effectiveOrderMode(s ?? {})))
  }, [])
  useEffect(() => load(false), [load])

  return {
    mode,
    fulfillment: resolveFulfillment(mode ?? 'both', chosen),
    setFulfillment: choose,
    /** Read the settings again, after the server refused an order the page thought was fine. */
    refreshMode: useCallback(() => load(true), [load]),
  }
}
