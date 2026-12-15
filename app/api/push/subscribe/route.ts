import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { getUserPermissions } from '@/lib/get-user-permissions'
import { isWebPushConfigured } from '@/lib/pwa/web-push'
import { staffPushAccess } from '@/lib/pwa/push-access'
import {
  isAllowedPushEndpoint,
  isPushRole,
  isUuid,
  orderAcceptsCustomerPush,
  parsePushSubscription,
} from '@/lib/pwa/push-subscription'

export const dynamic = 'force-dynamic'

const json = (body: unknown, status = 200) => NextResponse.json(body, { status })

async function readBody(req: NextRequest): Promise<Record<string, unknown>> {
  const body = await req.json().catch(() => null)
  return body && typeof body === 'object' ? (body as Record<string, unknown>) : {}
}

/**
 * Saves this browser's push subscription for one app.
 * Staff and drivers: signed in with the permission that app needs; the row carries their
 * user id (and driver id). Customers: no sign-in, the order id is the capability, exactly
 * as /track/[id] treats it, and the row is scoped to that one order.
 */
export async function POST(req: NextRequest) {
  const body = await readBody(req)
  const role = body.role
  const sub = parsePushSubscription(body.subscription)
  if (!isPushRole(role) || !sub) return json({ error: 'Invalid subscription' }, 400)
  if (!isWebPushConfigured()) return json({ error: 'Alerts are not set up yet' }, 503)

  const userAgent = req.headers.get('user-agent')?.slice(0, 300) ?? null
  const row = {
    endpoint: sub.endpoint,
    p256dh: sub.p256dh,
    auth: sub.auth,
    role,
    user_id: null as string | null,
    driver_id: null as string | null,
    order_id: null as string | null,
    user_agent: userAgent,
    updated_at: new Date().toISOString(),
  }

  if (role === 'customer') {
    const orderId = body.orderId
    if (!isUuid(orderId)) return json({ error: 'Invalid order' }, 400)
    const { data: order } = await supabaseAdmin.from('orders').select('id, status').eq('id', orderId).maybeSingle()
    if (!order) return json({ error: 'Order not found' }, 404)
    if (!orderAcceptsCustomerPush(order.status)) return json({ error: 'This order is finished' }, 409)
    // One row per device: never let a customer subscription replace a staff device's alerts.
    const { data: existing } = await supabaseAdmin
      .from('push_subscriptions').select('role').eq('endpoint', sub.endpoint).maybeSingle()
    if (existing && existing.role !== 'customer') return json({ error: 'This device already gets staff alerts' }, 409)
    row.order_id = orderId
  } else {
    const access = staffPushAccess(await getUserPermissions(), role)
    if (access.status !== 200) return json({ error: access.status === 401 ? 'Unauthorized' : 'Forbidden' }, access.status)
    row.user_id = access.userId
    if (role === 'driver') {
      const { data: driver } = await supabaseAdmin
        .from('drivers').select('id').eq('user_id', access.userId).eq('is_active', true).maybeSingle()
      if (!driver) return json({ error: 'Not a driver' }, 403)
      row.driver_id = driver.id
    }
  }

  const { error } = await supabaseAdmin.from('push_subscriptions').upsert(row, { onConflict: 'endpoint' })
  if (error) return json({ error: 'Could not save' }, 500)
  return json({ ok: true })
}

/** Removes this browser's subscription. Scoped to the caller: their user id, or the order. */
export async function DELETE(req: NextRequest) {
  const body = await readBody(req)
  const endpoint = body.endpoint
  if (!isAllowedPushEndpoint(endpoint)) return json({ error: 'Invalid endpoint' }, 400)

  if (body.role === 'customer') {
    if (!isUuid(body.orderId)) return json({ error: 'Invalid order' }, 400)
    await supabaseAdmin.from('push_subscriptions').delete()
      .eq('endpoint', endpoint).eq('role', 'customer').eq('order_id', body.orderId)
    return json({ ok: true })
  }

  const perms = await getUserPermissions()
  if (!perms?.userId) return json({ error: 'Unauthorized' }, 401)
  await supabaseAdmin.from('push_subscriptions').delete().eq('endpoint', endpoint).eq('user_id', perms.userId)
  return json({ ok: true })
}
