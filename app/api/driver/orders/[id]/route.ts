import { NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { buildDriverOrderUpdate, buildDriverRefuseUpdate } from '@/lib/order-status'
import { pushForOrderUpdate } from '@/lib/pwa/web-push'

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params

  const cookieStore = await cookies()
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() { return cookieStore.getAll() },
        setAll() {},
      },
    },
  )

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: perms } = await supabaseAdmin
    .from('staff_permissions')
    .select('role, permissions')
    .eq('email', user.email!)
    .maybeSingle()

  const hasDriverPerm = perms?.role === 'owner' || (perms?.permissions ?? []).includes('Driver')
  if (!hasDriverPerm) return NextResponse.json({ error: 'Not a driver' }, { status: 403 })

  const { data: driver } = await supabaseAdmin
    .from('drivers')
    .select('id')
    .eq('user_id', user.id)
    .eq('is_active', true)
    .maybeSingle()

  if (!driver) return NextResponse.json({ error: 'Not a driver' }, { status: 403 })

  const body = await request.json().catch(() => ({})) as { action?: unknown; return_reason?: unknown; reason?: unknown }
  const { action } = body

  if (action !== 'delivered' && action !== 'return_to_kitchen' && action !== 'refuse') {
    return NextResponse.json({ error: 'action must be delivered, return_to_kitchen or refuse' }, { status: 400 })
  }

  const update = action === 'refuse'
    ? buildDriverRefuseUpdate(driver.id, typeof body.reason === 'string' ? body.reason : undefined, new Date())
    : buildDriverOrderUpdate(action, typeof body.return_reason === 'string' ? body.return_reason : undefined)

  // Only this driver's order, and only while it is still out for delivery. The guard is on the
  // update itself so a double tap or a dispatcher change in between cannot both apply.
  const { data: updated, error: updateError } = await supabaseAdmin
    .from('orders')
    .update(update)
    .eq('id', id)
    .eq('driver_id', driver.id)
    .eq('delivery_status', 'out_for_delivery')
    .select('id')

  if (updateError) {
    console.error('[driver/orders] update failed', id, action, updateError.message)
    return NextResponse.json({ error: 'Could not update the order. Please try again.' }, { status: 500 })
  }
  if (!updated || updated.length === 0) {
    return NextResponse.json({ error: 'Order not found or already completed' }, { status: 404 })
  }

  // Available again only once no other stop is still on this driver's run.
  const { count: remaining } = await supabaseAdmin
    .from('orders')
    .select('id', { count: 'exact', head: true })
    .eq('driver_id', driver.id)
    .eq('delivery_status', 'out_for_delivery')
  if (!remaining) {
    await supabaseAdmin.from('drivers').update({ status: 'available' }).eq('id', driver.id)
  }

  // Customer push for a delivered order (a refusal or return is not their news). After the
  // response, never failing this update.
  if (action === 'delivered') pushForOrderUpdate(id, { status: 'delivered' })

  // No customer email from the driver app: the only customer email is the kitchen-accept one.
  return NextResponse.json({ success: true })
}
