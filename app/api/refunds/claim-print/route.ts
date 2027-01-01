import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { getUserPermissions, hasPermission } from '@/lib/get-user-permissions'
import type { RefundReceiptData } from '@/lib/refunds/refund-receipt'
import { loadRefundReceipt, REFUND_COLUMNS, type RefundRow } from '@/lib/refunds/refund-receipt-server'
import { isUuid } from '@/lib/vouchers/campaign'

export const dynamic = 'force-dynamic'

/** A tablet switched on later than this does not print the refunds it missed. */
const CLAIM_WINDOW_MS = 12 * 60 * 60 * 1000

/**
 * POST { id? } → { receipts }: the refund slips this device must now print.
 *
 * The one gate for every automatic print. The database sets printed_at only where it is still
 * empty, so of two devices or screens asking at once, one gets the slip and the other gets none.
 * Without an id it claims every recent slip still waiting (the kitchen board).
 */
export async function POST(request: NextRequest) {
  const perms = await getUserPermissions()
  if (!perms) return NextResponse.json({ error: 'Sign in as staff' }, { status: 401 })
  const body = await request.json().catch(() => null)
  const id: unknown = body?.id
  const allowed = hasPermission(perms, 'Kitchen')
    || (id !== undefined && (hasPermission(perms, 'Refunds') || hasPermission(perms, 'Receipts')))
  if (!allowed) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  if (id !== undefined && !isUuid(id)) return NextResponse.json({ error: 'Choose a refund.' }, { status: 400 })

  let claim = supabaseAdmin.from('refunds')
    .update({ printed_at: new Date().toISOString() })
    .eq('status', 'succeeded').is('printed_at', null)
    .gte('created_at', new Date(Date.now() - CLAIM_WINDOW_MS).toISOString())
  if (id !== undefined) claim = claim.eq('id', id as string)
  const { data, error } = await claim.select(REFUND_COLUMNS)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const receipts: RefundReceiptData[] = []
  let failed = false
  for (const refund of (data ?? []) as unknown as RefundRow[]) {
    try {
      const receipt = await loadRefundReceipt(refund)
      if (receipt) receipts.push(receipt)
    } catch (err) {
      failed = true
      console.error('Refund slip not built, claim returned', refund.id, err)
      await supabaseAdmin.from('refunds').update({ printed_at: null }).eq('id', refund.id)
    }
  }
  // Slips already claimed must still be handed over, even if another one failed.
  if (failed && receipts.length === 0) return NextResponse.json({ error: 'Could not load the refund slip.' }, { status: 500 })
  return NextResponse.json({ receipts })
}
