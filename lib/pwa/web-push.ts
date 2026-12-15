// Server-side Web Push (VAPID). Every export here is best effort and never throws: an
// alert that fails to send must never fail the payment, order or driver update that
// triggered it. Missing VAPID keys make every call a quiet no-op.

import webpush from 'web-push'
import { after } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { pwaIconUrl, type PwaAppKey } from './apps'
import {
  customerStatusMessage,
  driverAssignedMessage,
  staffNewOrderMessage,
  type PushMessage,
  type PushRole,
  type StaffOrderSummary,
} from './push-subscription'

const DEFAULT_SUBJECT = 'mailto:orders@newchickentime.com'
/** Per-send network timeout, ms. */
const SEND_TIMEOUT_MS = 5000
/** Ceiling on one whole notify call, ms, so after() never holds a function open long. */
const TASK_TIMEOUT_MS = 8000

interface VapidConfig { publicKey: string; privateKey: string; subject: string }

function vapidConfig(): VapidConfig | null {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim()
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim()
  if (!publicKey || !privateKey) return null
  return { publicKey, privateKey, subject: process.env.VAPID_SUBJECT?.trim() || DEFAULT_SUBJECT }
}

export function isWebPushConfigured(): boolean {
  return vapidConfig() !== null
}

/** The public key for the browser's subscribe call. Never the private key. */
export function vapidPublicKey(): string | null {
  return vapidConfig()?.publicKey ?? null
}

interface SubscriptionRow { endpoint: string; p256dh: string; auth: string; role: PushRole }

export interface SendResult { sent: number; removed: number; failed: number }
const NOTHING: SendResult = { sent: 0, removed: 0, failed: 0 }

function iconFor(role: PushRole): string {
  const app: PwaAppKey = role
  return pwaIconUrl(app, 192, 'any', 'push')
}

/**
 * Sends one message to each row. A 404 or 410 from the push service means the browser
 * dropped that subscription for good, so its row is deleted.
 */
export async function sendToSubscriptions(rows: SubscriptionRow[], message: (row: SubscriptionRow) => PushMessage): Promise<SendResult> {
  const vapid = vapidConfig()
  if (!vapid || rows.length === 0) return NOTHING
  const result: SendResult = { sent: 0, removed: 0, failed: 0 }
  const stale: string[] = []
  await Promise.all(rows.map(async (row) => {
    const msg = message(row)
    const icon = msg.icon ?? iconFor(row.role)
    const payload = JSON.stringify({ ...msg, icon, badge: msg.badge ?? icon })
    try {
      await webpush.sendNotification(
        { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
        payload,
        { vapidDetails: vapid, TTL: 60 * 60, urgency: 'high', timeout: SEND_TIMEOUT_MS },
      )
      result.sent++
    } catch (err) {
      const status = (err as { statusCode?: number })?.statusCode
      if (status === 404 || status === 410) stale.push(row.endpoint)
      else result.failed++
    }
  }))
  if (stale.length) {
    const { error } = await supabaseAdmin.from('push_subscriptions').delete().in('endpoint', stale)
    if (!error) result.removed = stale.length
  }
  return result
}

async function rowsWhere(filter: { roles: PushRole[]; driverId?: string; orderId?: string }): Promise<SubscriptionRow[]> {
  let q = supabaseAdmin.from('push_subscriptions').select('endpoint, p256dh, auth, role').in('role', filter.roles)
  if (filter.driverId) q = q.eq('driver_id', filter.driverId)
  if (filter.orderId) q = q.eq('order_id', filter.orderId)
  const { data, error } = await q
  if (error) return []
  return (data ?? []) as SubscriptionRow[]
}

async function guarded(work: () => Promise<SendResult>): Promise<SendResult> {
  if (!isWebPushConfigured()) return NOTHING
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      work(),
      new Promise<SendResult>((resolve) => { timer = setTimeout(() => resolve(NOTHING), TASK_TIMEOUT_MS) }),
    ])
  } catch (err) {
    console.warn('Web push skipped:', err instanceof Error ? err.message : err)
    return NOTHING
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/** New paid order: every admin and kitchen subscription. */
export function notifyStaffNewOrder(order: StaffOrderSummary): Promise<SendResult> {
  return guarded(async () => {
    const rows = await rowsWhere({ roles: ['admin', 'kitchen'] })
    return sendToSubscriptions(rows, (row) => staffNewOrderMessage(order, row.role === 'kitchen' ? 'kitchen' : 'admin'))
  })
}

/** A delivery handed to a driver: only that driver's subscriptions. */
export function notifyDriverAssigned(driverId: string, order: { id: string; delivery_postcode?: string | null }): Promise<SendResult> {
  return guarded(async () => {
    if (!driverId) return NOTHING
    const rows = await rowsWhere({ roles: ['driver'], driverId })
    return sendToSubscriptions(rows, () => driverAssignedMessage(order))
  })
}

/** A customer-visible step: only the customer subscriptions for that one order. */
export function notifyCustomerOrderStatus(orderId: string, status: string, orderNumber?: string): Promise<SendResult> {
  return guarded(async () => {
    const message = customerStatusMessage(orderId, status, orderNumber)
    if (!message || !orderId) return NOTHING
    const rows = await rowsWhere({ roles: ['customer'], orderId })
    return sendToSubscriptions(rows, () => message)
  })
}

/**
 * Runs a notify call after the response is sent (next/server after()), so the route's
 * own work and response never wait on, or fail because of, a push. Outside a request
 * scope after() throws; then it just runs detached. Never throws.
 */
export function schedulePush(task: () => Promise<unknown>): void {
  if (!isWebPushConfigured()) return
  const run = () => Promise.resolve().then(task).catch(() => {})
  try {
    after(run)
  } catch {
    void run()
  }
}

/**
 * The pushes an order row update implies, scheduled after the response: the newly
 * assigned driver (not a re-save to the same one) and the customer, when the new
 * status is one they hear about. For the kitchen, dispatch and driver routes.
 */
export function pushForOrderUpdate(
  orderId: string,
  update: { status?: unknown; driver_id?: unknown },
  previousDriverId?: string | null,
): void {
  schedulePush(async () => {
    const driverId = typeof update.driver_id === 'string' ? update.driver_id : null
    await Promise.all([
      driverId && driverId !== previousDriverId ? notifyDriverAssigned(driverId, { id: orderId }) : null,
      typeof update.status === 'string' ? notifyCustomerOrderStatus(orderId, update.status) : null,
    ])
  })
}
