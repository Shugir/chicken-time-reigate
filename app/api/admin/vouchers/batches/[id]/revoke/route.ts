import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { refuse, voucherAdminRoute } from '@/lib/vouchers/admin-route'
import { isUuid } from '@/lib/vouchers/campaign'
import { loadBatches } from '@/lib/vouchers/issuing-server'

export const dynamic = 'force-dynamic'

/** Revokes every code in the batch, for good. Orders already placed with one are unaffected. */
export const POST = voucherAdminRoute<{ id: string }>(async ({ params }) => {
  const [batch] = isUuid(params.id) ? await loadBatches(params.id) : []
  if (!batch) return refuse(404, 'Batch not found.')
  const { count, error } = await supabaseAdmin
    .from('vouchers').update({ status: 'revoked' }, { count: 'exact' }).eq('batch_id', params.id).neq('status', 'revoked')
  if (error) throw error
  const [after] = await loadBatches(params.id)
  return NextResponse.json({ revoked: count ?? 0, batch: after })
})
