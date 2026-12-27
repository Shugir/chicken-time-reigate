import { NextResponse } from 'next/server'
import { customerAdminRoute } from '@/lib/customers/admin-route'
import { CUSTOMERS_PER_PAGE, directoryArgs, type CustomerRow } from '@/lib/customers/console'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { readBody } from '@/lib/vouchers/admin-route'

/** Search and filter customers. A POST, so names and phone numbers stay out of URLs and their logs. */
export const POST = customerAdminRoute(async ({ request }) => {
  const body = await readBody(request)
  const page = Number.isSafeInteger(body.page) ? Math.min(Math.max(1, body.page as number), 100_000) : 1
  const [found, tiers] = await Promise.all([
    supabaseAdmin.rpc('admin_customer_directory', {
      ...directoryArgs(body), p_limit: CUSTOMERS_PER_PAGE, p_offset: (page - 1) * CUSTOMERS_PER_PAGE,
    }),
    supabaseAdmin.from('loyalty_tiers').select('id, name').order('threshold'),
  ])
  if (found.error) throw found.error
  if (tiers.error) throw tiers.error
  const customers = found.data as (CustomerRow & { total: number })[]
  const total = Number(customers[0]?.total ?? 0)
  return NextResponse.json({ customers, total, page, pages: Math.max(1, Math.ceil(total / CUSTOMERS_PER_PAGE)), tiers: tiers.data })
})
