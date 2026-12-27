import { NextRequest, NextResponse } from 'next/server'
import { getUserPermissions, hasPermission } from '@/lib/get-user-permissions'
import { ORDERS_DISPATCH_PERMISSION } from '@/lib/staff/promote'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { acceptOrder, rejectOrder, updateFromDispatch, updateFromKitchen } from '@/lib/orders/transitions'
import { isWorkflowAction, orderStatusLabel, workflowActions } from '@/lib/orders/workflow'

export const dynamic = 'force-dynamic'

/**
 * One workflow step on an order, from Order Management > Orders. Each step runs the same
 * code as its button in /ops. The list on screen can be behind, so the step is checked
 * against the order's status now.
 */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const perms = await getUserPermissions()
  if (!perms) return NextResponse.json({ error: 'Sign in as staff' }, { status: 401 })
  if (!hasPermission(perms, ORDERS_DISPATCH_PERMISSION)) {
    return NextResponse.json({ error: 'You do not have permission to manage orders' }, { status: 403 })
  }

  const { id } = await params
  const body = await request.json().catch(() => null)
  const action: unknown = body?.action
  if (!isWorkflowAction(action)) return NextResponse.json({ error: 'Unknown action' }, { status: 400 })

  const { data: order } = await supabaseAdmin.from('orders').select('status, order_type').eq('id', id).maybeSingle()
  if (!order) return NextResponse.json({ error: 'Order not found' }, { status: 404 })
  if (!workflowActions(order).includes(action)) {
    return NextResponse.json(
      { error: `This order is now "${orderStatusLabel(order.status)}", so that step is not available` },
      { status: 409 },
    )
  }

  switch (action) {
    case 'accept':
      return acceptOrder(id)
    case 'ready':
      return updateFromKitchen(id, { status: 'ready' })
    case 'complete':
      return updateFromDispatch({ order_id: id, action: 'delivered' })
    case 'cancel':
      // Before the shop accepts, cancelling releases the card hold. After that the card has
      // been charged, and as on the Dispatch board the money goes back through Refunds.
      return order.status === 'pending_approval'
        ? rejectOrder(id, body)
        : updateFromDispatch({ order_id: id, action: 'cancel', reinstate_voucher: body.reinstate_voucher })
    case 'assign': {
      const driverId: unknown = body.driver_id
      if (typeof driverId !== 'string' || !driverId) {
        return NextResponse.json({ error: 'Choose a driver' }, { status: 400 })
      }
      const { data: driver } = await supabaseAdmin
        .from('drivers').select('id').eq('id', driverId).eq('is_active', true).maybeSingle()
      if (!driver) return NextResponse.json({ error: 'That driver is not active' }, { status: 409 })
      return updateFromDispatch({ order_id: id, driver_id: driver.id })
    }
  }
}
