import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { getUserPermissions, hasPermission } from '@/lib/get-user-permissions'
import { loadRefundReceipt, REFUND_COLUMNS, type RefundRow } from '@/lib/refunds/refund-receipt-server'

export const dynamic = 'force-dynamic'

/** GET ?id=<refund id> → the data for one printable refund receipt. Refunds or Receipts staff. */
export async function GET(request: NextRequest) {
  const perms = await getUserPermissions()
  if (!perms) return NextResponse.json({ error: 'Sign in as staff' }, { status: 401 })
  if (!hasPermission(perms, 'Refunds') && !hasPermission(perms, 'Receipts')) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }
  const id = request.nextUrl.searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })

  const { data: refund, error } = await supabaseAdmin
    .from('refunds').select(REFUND_COLUMNS).eq('id', id).maybeSingle<RefundRow>()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!refund) return NextResponse.json({ error: 'Refund not found.' }, { status: 404 })
  if (refund.status !== 'succeeded') return NextResponse.json({ error: 'Only completed refunds have a receipt.' }, { status: 409 })

  try {
    const receipt = await loadRefundReceipt(refund)
    if (!receipt) return NextResponse.json({ error: 'Order not found.' }, { status: 404 })
    return NextResponse.json({ receipt })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
