import { NextResponse } from 'next/server'
import { readBody, refuse, voucherAdminRoute } from '@/lib/vouchers/admin-route'
import { lookUpVouchers } from '@/lib/vouchers/inspect-server'

export const dynamic = 'force-dynamic'

/** By code, customer name, email or phone. A POST, so personal details stay out of URL logs. */
export const POST = voucherAdminRoute(async ({ request }) => {
  const { q } = await readBody(request)
  if (typeof q !== 'string' || q.trim().length < 3) return refuse(400, 'Enter a full code, a UK phone number, or at least 3 letters of an email or name.')
  return NextResponse.json(await lookUpVouchers(q))
})
