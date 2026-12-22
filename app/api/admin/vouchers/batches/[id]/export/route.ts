import { supabaseAdmin } from '@/lib/supabase-admin'
import { refuse, voucherAdminRoute } from '@/lib/vouchers/admin-route'
import { isUuid } from '@/lib/vouchers/campaign'
import { batchCsv, type ExportRow } from '@/lib/vouchers/issuing'

export const dynamic = 'force-dynamic'

export const GET = voucherAdminRoute<{ id: string }>(async ({ params }) => {
  if (!isUuid(params.id)) return refuse(404, 'Batch not found.')
  const { data, error } = await supabaseAdmin.rpc('voucher_batch_export', { p_batch_id: params.id })
  if (error) throw error
  const rows = (data ?? []) as ExportRow[]
  if (rows.length === 0) return refuse(404, 'Batch not found.')
  return new Response(batchCsv(rows), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="vouchers-${params.id.slice(0, 8)}.csv"`,
      'Cache-Control': 'no-store',
    },
  })
})
