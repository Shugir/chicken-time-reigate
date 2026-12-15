import { NextRequest, NextResponse } from 'next/server'
import { pingDrivers } from '@/lib/driver/assignment-ping'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { getUserPermissions, hasPermission } from '@/lib/get-user-permissions'
import { pushForOrderUpdate } from '@/lib/pwa/web-push'

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const perms = await getUserPermissions()
  if (!perms || !hasPermission(perms, 'Kitchen')) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const { id } = await params
  const { status, driver_id, delivery_status } = await request.json()

  // Fetch current driver when we need to manage driver status transitions
  const needsDriverLookup =
    status === 'preparing' || // revert: must free old driver
    (driver_id !== undefined && status === undefined) // reassign: swap old → new
  let oldDriverId: string | null = null
  if (needsDriverLookup) {
    const { data } = await supabaseAdmin.from('orders').select('driver_id').eq('id', id).single()
    oldDriverId = data?.driver_id ?? null
  }

  const updates: Record<string, unknown> = {}
  if (status          !== undefined) updates.status          = status
  if (driver_id       !== undefined) updates.driver_id       = driver_id
  if (delivery_status !== undefined) updates.delivery_status = delivery_status

  const { error } = await supabaseAdmin
    .from('orders')
    .update(updates)
    .eq('id', id)

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // Driver status management
  if (status === 'preparing' && oldDriverId) {
    // Revert to prep: free the previously assigned driver
    await supabaseAdmin.from('drivers').update({ status: 'available' }).eq('id', oldDriverId)
  } else if (status === 'dispatched' && driver_id) {
    // Initial dispatch: mark driver on_delivery
    await supabaseAdmin.from('drivers').update({ status: 'on_delivery' }).eq('id', driver_id)
  } else if (driver_id !== undefined && driver_id !== null && status === undefined) {
    // Reassignment: free old driver, assign new
    if (oldDriverId && oldDriverId !== driver_id) {
      await supabaseAdmin.from('drivers').update({ status: 'available' }).eq('id', oldDriverId)
    }
    await supabaseAdmin.from('drivers').update({ status: 'on_delivery' }).eq('id', driver_id)
  }

  if (driver_id !== undefined || status !== undefined) await pingDrivers([oldDriverId, driver_id])
  // Driver and customer push alerts: after the response, never failing this update.
  pushForOrderUpdate(id, updates, oldDriverId)

  return NextResponse.json({ success: true })
}
