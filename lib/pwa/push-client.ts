// Browser side of Web Push: is it possible here, is this device subscribed, and the
// subscribe/unsubscribe round trips to /api/push/subscribe. Never throws to the UI.

import type { PushRole } from './push-subscription'

export interface PushStatus { configured: boolean; publicKey: string | null }

const OFF: PushStatus = { configured: false, publicKey: null }
const ROLE_KEY = 'ct-push-role'
const ORDERS_KEY = 'ct-push-orders'

let statusPromise: Promise<PushStatus> | null = null

/** /api/push/status, fetched once per page load. Any failure reads as "not configured". */
export function fetchPushStatus(): Promise<PushStatus> {
  statusPromise ??= fetch('/api/push/status', { cache: 'no-store' })
    .then((r) => (r.ok ? (r.json() as Promise<PushStatus>) : OFF))
    .catch(() => OFF)
  return statusPromise
}

export function pushSupported(): boolean {
  return typeof window !== 'undefined'
    && 'serviceWorker' in navigator
    && 'PushManager' in window
    && 'Notification' in window
}

/** The site's service worker, if one is registered (production only). Never waits. */
async function registration(): Promise<ServiceWorkerRegistration | null> {
  try {
    return (await navigator.serviceWorker.getRegistration('/')) ?? null
  } catch {
    return null
  }
}

function base64UrlToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4)
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'))
  const out = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

function readOrders(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(ORDERS_KEY) ?? '[]')
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}
function writeOrders(ids: string[]) {
  try { localStorage.setItem(ORDERS_KEY, JSON.stringify(ids.slice(-20))) } catch { /* private mode */ }
}

export type PushState = 'unavailable' | 'blocked' | 'off' | 'on'

/** What the toggle should show for this role (and order) on this device. */
export async function readPushState(role: PushRole, orderId?: string): Promise<PushState> {
  if (!pushSupported()) return 'unavailable'
  const status = await fetchPushStatus()
  if (!status.configured || !status.publicKey) return 'unavailable'
  const reg = await registration()
  if (!reg) return 'unavailable'
  if (Notification.permission === 'denied') return 'blocked'
  const sub = await reg.pushManager.getSubscription().catch(() => null)
  if (!sub) return 'off'
  if (role === 'customer') return orderId && readOrders().includes(orderId) ? 'on' : 'off'
  try { return localStorage.getItem(ROLE_KEY) === role ? 'on' : 'off' } catch { return 'off' }
}

/** Asks permission (must run inside the tap), subscribes and saves it server-side. */
export async function enablePush(role: PushRole, orderId?: string): Promise<PushState | 'error'> {
  try {
    const status = await fetchPushStatus()
    const reg = await registration()
    if (!status.publicKey || !reg) return 'unavailable'
    const permission = await Notification.requestPermission()
    if (permission === 'denied') return 'blocked'
    if (permission !== 'granted') return 'off'
    const sub = (await reg.pushManager.getSubscription())
      ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64UrlToBytes(status.publicKey) }))
    const res = await fetch('/api/push/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role, orderId, subscription: sub.toJSON() }),
    })
    if (!res.ok) return 'error'
    if (role === 'customer') {
      // One row per device (unique endpoint): following this order replaces any earlier one.
      if (orderId) writeOrders([orderId])
    } else {
      try { localStorage.setItem(ROLE_KEY, role) } catch { /* private mode */ }
    }
    return 'on'
  } catch {
    return 'error'
  }
}

/** Removes the server row for this role; staff devices also drop the browser subscription. */
export async function disablePush(role: PushRole, orderId?: string): Promise<PushState | 'error'> {
  try {
    const reg = await registration()
    const sub = reg ? await reg.pushManager.getSubscription() : null
    if (sub) {
      const res = await fetch('/api/push/subscribe', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role, orderId, endpoint: sub.endpoint }),
      })
      if (!res.ok) return 'error'
      // A customer may follow other orders from this device: keep the browser subscription.
      if (role !== 'customer') await sub.unsubscribe().catch(() => false)
    }
    if (role === 'customer') writeOrders(readOrders().filter((id) => id !== orderId))
    else try { localStorage.removeItem(ROLE_KEY) } catch { /* private mode */ }
    return 'off'
  } catch {
    return 'error'
  }
}
