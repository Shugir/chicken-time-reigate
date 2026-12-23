import { NextResponse } from 'next/server'
import { getStoreBasics } from '@/lib/marketing-settings-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { refuse, voucherAdminRoute } from '@/lib/vouchers/admin-route'
import { isUuid } from '@/lib/vouchers/campaign'
import { loadBatches } from '@/lib/vouchers/issuing-server'
import { isPrintable, toSheets, type PrintBatch, type PrintJob } from '@/lib/vouchers/print'

export const dynamic = 'force-dynamic'

/** The sheets of a batch, ready to lay out, with the shop's details for the footer. */
export const GET = voucherAdminRoute<{ id: string }>(async ({ params }) => {
  const [batch] = isUuid(params.id) ? await loadBatches(params.id) : []
  if (!batch) return refuse(404, 'Batch not found.')
  if (!isPrintable(batch)) return refuse(409, 'Only booklets and print batches can be printed, and only while some of their codes still work.')
  const [{ data, error }, store] = await Promise.all([
    supabaseAdmin.rpc('voucher_batch_print', { p_batch_id: params.id }), getStoreBasics(),
  ])
  if (error) throw error
  const print = data as PrintBatch
  const job: PrintJob = {
    name: print.batch_name, leftOut: print.left_out, sheets: toSheets(print),
    shop: { address: store.store_address, phone: store.contact_phone, logoUrl: store.logo_url },
  }
  return NextResponse.json(job, { headers: { 'Cache-Control': 'no-store' } })
})
