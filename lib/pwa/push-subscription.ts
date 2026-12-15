// Pure rules for Web Push: which subscriptions are accepted, and what each alert says.
// No web-push, no Supabase, no env — so every branch is tested directly.

export type PushRole = 'admin' | 'kitchen' | 'driver' | 'customer'
export const PUSH_ROLES: readonly PushRole[] = ['admin', 'kitchen', 'driver', 'customer']

export interface PushSubscriptionInput {
  endpoint: string
  p256dh: string
  auth: string
}

/**
 * Push services the browsers actually use. The server POSTs to whatever endpoint is
 * stored, and the customer route needs no sign-in, so an arbitrary URL here would let
 * anyone aim the server at an internal address. Only these hosts (or their subdomains).
 */
const PUSH_HOSTS = [
  'fcm.googleapis.com',            // Chrome, Edge (Chromium), Android, Samsung
  'push.services.mozilla.com',     // Firefox
  'notify.windows.com',            // legacy Edge / Windows (WNS)
  'push.apple.com',                // Safari 16+, iOS/iPadOS home-screen apps
]

const KEY_RE = /^[A-Za-z0-9_-]+={0,2}$/

export function isAllowedPushEndpoint(endpoint: unknown): endpoint is string {
  if (typeof endpoint !== 'string' || endpoint.length > 1024) return false
  let url: URL
  try { url = new URL(endpoint) } catch { return false }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return false
  const host = url.hostname.toLowerCase()
  return PUSH_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))
}

/** The browser's PushSubscription JSON, checked. Null when anything is off. */
export function parsePushSubscription(raw: unknown): PushSubscriptionInput | null {
  if (!raw || typeof raw !== 'object') return null
  const sub = raw as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } }
  if (!isAllowedPushEndpoint(sub.endpoint)) return null
  const p256dh = sub.keys?.p256dh
  const auth = sub.keys?.auth
  if (typeof p256dh !== 'string' || p256dh.length > 200 || !KEY_RE.test(p256dh)) return null
  if (typeof auth !== 'string' || auth.length > 100 || !KEY_RE.test(auth)) return null
  return { endpoint: sub.endpoint, p256dh, auth }
}

export function isPushRole(v: unknown): v is PushRole {
  return typeof v === 'string' && (PUSH_ROLES as readonly string[]).includes(v)
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export function isUuid(v: unknown): v is string {
  return typeof v === 'string' && UUID_RE.test(v)
}

/** "#AB12CD": the short reference used on receipts, emails and the kitchen ticket. */
export function orderRef(orderId: string): string {
  return `#${orderId.slice(-6).toUpperCase()}`
}

/** Orders a customer can still get updates for. Finished or cancelled ones cannot. */
const FINISHED = new Set(['delivered', 'completed', 'cancelled', 'failed', 'refunded'])
export function orderAcceptsCustomerPush(status: string | null | undefined): boolean {
  return Boolean(status) && !FINISHED.has(status as string)
}

export interface PushMessage {
  title: string
  body: string
  url: string
  tag: string
  icon?: string
  badge?: string
}

/**
 * The customer-facing alert for a status, or null when that status is not worth a push.
 * Keys are the orders.status values the routes write, plus the delivery_status
 * `out_for_delivery` and a plain `confirmed`, so callers can pass whichever they hold.
 */
export function customerStatusMessage(orderId: string, status: string, orderNumber?: string): PushMessage | null {
  const ref = orderNumber || orderRef(orderId)
  const text: Record<string, [string, string]> = {
    confirmed: ['Order confirmed', `${ref} is confirmed. We'll let you know when it's ready.`],
    preparing: ['Order confirmed', `${ref} is being prepared now.`],
    ready: ['Your order is ready', `${ref} is packed and ready.`],
    dispatched: ['On its way', `${ref} is out for delivery.`],
    out_for_delivery: ['On its way', `${ref} is out for delivery.`],
    delivered: ['Delivered', `${ref} has been delivered. Enjoy!`],
  }
  const t = text[status]
  if (!t) return null
  return { title: t[0], body: t[1], url: `/track/${orderId}`, tag: `order-${orderId}` }
}

export interface StaffOrderSummary {
  id: string
  total_amount?: number | string | null
  order_type?: string | null
}

export function staffNewOrderMessage(order: StaffOrderSummary, role: 'admin' | 'kitchen'): PushMessage {
  const total = Number(order.total_amount)
  const money = Number.isFinite(total) ? ` · £${total.toFixed(2)}` : ''
  const kind = order.order_type === 'collection' || order.order_type === 'pickup' ? 'Collection' : order.order_type === 'delivery' ? 'Delivery' : 'Order'
  return {
    title: `New order ${orderRef(order.id)}`,
    body: `${kind}${money}`,
    // /admin/redirect sends each staff member to the first admin page they may open.
    url: role === 'kitchen' ? '/ops?view=kitchen' : '/admin/redirect',
    tag: `new-order-${order.id}`,
  }
}

export function driverAssignedMessage(order: { id: string; delivery_postcode?: string | null }): PushMessage {
  const where = order.delivery_postcode ? ` to ${order.delivery_postcode.toUpperCase()}` : ''
  return {
    title: 'New delivery assigned',
    body: `${orderRef(order.id)}${where}`,
    url: '/driver/dashboard',
    tag: `driver-${order.id}`,
  }
}
