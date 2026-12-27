import { customerAdminRoute, recordAction } from '@/lib/customers/admin-route'
import { customersCsv, directoryArgs, type CustomerRow } from '@/lib/customers/console'
import { londonToday } from '@/lib/reports/periods'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { readBody } from '@/lib/vouchers/admin-route'

/** The API returns at most this many rows at a time (max_rows in supabase/config.toml). */
const CHUNK = 1000

/** Everyone matching the search and filters, as a CSV file. */
export const POST = customerAdminRoute(async ({ request, perms }) => {
  const args = directoryArgs(await readBody(request))
  const rows: CustomerRow[] = []
  for (;;) {
    const { data, error } = await supabaseAdmin.rpc('admin_customer_directory', { ...args, p_limit: CHUNK, p_offset: rows.length })
    if (error) throw error
    rows.push(...(data as CustomerRow[]))
    if (data.length < CHUNK) break
  }
  // Before the file is handed over: a copy of customer data never leaves without a record.
  // The filters are kept, but not the search, which is usually somebody's name or number.
  const { p_orders, p_tier, p_marketing, p_status } = args
  await recordAction(perms, null, 'export', { rows: rows.length, searched: 'p_text' in args, p_orders, p_tier, p_marketing, p_status })
  return new Response(customersCsv(rows), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="customers-${londonToday(new Date())}.csv"`,
      'Cache-Control': 'no-store',
    },
  })
})
