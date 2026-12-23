/**
 * Which ways of ordering the shop is offering, as set in Admin > Store Settings and stored in
 * `store_settings.order_mode`. Shared by the settings page, the storefront and the server checks.
 */
export const ORDER_MODES = ['both', 'delivery_only', 'collection_only', 'disabled'] as const
export type OrderMode = (typeof ORDER_MODES)[number]

/** 'pickup' (not 'collection') to match orders.order_type. */
export type Fulfillment = 'delivery' | 'pickup'

export const ORDERING_PAUSED = 'Online ordering is paused right now'

export function isOrderMode(value: unknown): value is OrderMode {
  return (ORDER_MODES as readonly unknown[]).includes(value)
}

/**
 * The mode in force. `is_accepting_orders` is the older on/off switch: a shop paused with it
 * stays paused, whatever the mode column says.
 */
export function effectiveOrderMode(
  settings: { order_mode?: unknown; is_accepting_orders?: boolean | null },
): OrderMode {
  if (settings.is_accepting_orders === false) return 'disabled'
  return isOrderMode(settings.order_mode) ? settings.order_mode : 'both'
}

/** What the customer gets: their own choice, unless the shop only offers one. */
export function resolveFulfillment(mode: OrderMode, chosen: Fulfillment): Fulfillment {
  if (mode === 'delivery_only') return 'delivery'
  if (mode === 'collection_only') return 'pickup'
  return chosen
}

/** The notice shown in place of the switch when only one way of ordering is on. */
export function lockedNotice(mode: OrderMode): string | null {
  if (mode === 'delivery_only') return 'Delivery only right now'
  if (mode === 'collection_only') return 'Collection only right now'
  return null
}

export interface OrderModeRefusal { status: 400 | 503; body: { error: string; code: string } }

/**
 * The server's answer to an order or quote, or null when it may go ahead. Settings that could
 * not be read refuse the order: a paused shop must not take one because of a failed lookup.
 * Anything other than 'pickup' is a delivery, as it is when the order is priced.
 */
export function orderModeRefusal(
  settings: { order_mode?: unknown; is_accepting_orders?: boolean | null } | null | undefined,
  orderType: unknown,
): OrderModeRefusal | null {
  if (!settings) {
    return { status: 503, body: { error: 'Could not check whether we are taking orders. Please try again.', code: 'settings_unavailable' } }
  }
  const refuse = (error: string): OrderModeRefusal => ({ status: 400, body: { error, code: 'order_mode' } })
  const mode = effectiveOrderMode(settings)
  if (mode === 'disabled') return refuse(`${ORDERING_PAUSED}. Please try again later.`)
  const wanted: Fulfillment = orderType === 'pickup' ? 'pickup' : 'delivery'
  if (resolveFulfillment(mode, wanted) === wanted) return null
  return refuse(wanted === 'delivery'
    ? 'Delivery is not available right now. Please choose Collection.'
    : 'Collection is not available right now. Please choose Delivery.')
}
