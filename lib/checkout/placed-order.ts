import { CART_KEY, CART_SPENT_EVENT, PENDING_DEALS_KEY, PENDING_KEY, type StorageLike } from '@/lib/use-cart'
import { forgetStoredVouchers } from '@/lib/vouchers/session'

/** The order this tab last sent to Stripe, until it is known whether it was paid for. */
export const PLACED_ORDER_KEY = 'placedOrder'

const SPENT_KEYS = [CART_KEY, PENDING_KEY, PENDING_DEALS_KEY, 'pendingCart', 'pendingPins', PLACED_ORDER_KEY]

export function rememberPlacedOrder(storage: StorageLike, orderId: unknown): void {
  if (typeof orderId !== 'string' || !orderId) return
  try {
    storage.setItem(PLACED_ORDER_KEY, orderId)
  } catch {
    // blocked storage: the confirmation page still clears the cart
  }
}

/** Empties everything the paid order was built from, and tells the page and the header badge. */
export function spendCart(storage: StorageLike): void {
  for (const key of SPENT_KEYS) storage.removeItem(key)
  forgetStoredVouchers()
  window.dispatchEvent(new Event(CART_SPENT_EVENT))
}

/**
 * Empties the cart of an order that was paid for without the customer reaching the
 * confirmation page. An unpaid order keeps its cart, so somebody who backed out of Stripe
 * can carry on; one that was cancelled is forgotten and its cart kept too.
 */
export async function settlePlacedOrder(storage: StorageLike, statusOf: (orderId: string) => Promise<string | null>): Promise<void> {
  const orderId = storage.getItem(PLACED_ORDER_KEY)
  if (!orderId) return
  const status = await statusOf(orderId)
  // Another order may have been placed, or this one settled, while the answer was on its way.
  if (!status || status === 'pending' || storage.getItem(PLACED_ORDER_KEY) !== orderId) return
  if (status === 'cancelled') storage.removeItem(PLACED_ORDER_KEY)
  else spendCart(storage)
}

/** The order's status, or null when it cannot be read just now. */
export async function fetchOrderStatus(orderId: string): Promise<string | null> {
  try {
    const res = await fetch(`/api/track?id=${encodeURIComponent(orderId)}`, { cache: 'no-store' })
    return res.ok ? ((await res.json()) as { status?: string }).status ?? null : null
  } catch {
    return null
  }
}
