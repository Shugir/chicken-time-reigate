import { NextResponse } from 'next/server'
import { readBody, refuse, voucherAdminRoute } from '@/lib/vouchers/admin-route'
import { findCustomers } from '@/lib/vouchers/inspect-server'
import { isSegment } from '@/lib/vouchers/issuing'
import { countSegment } from '@/lib/vouchers/issuing-server'

export const dynamic = 'force-dynamic'

/** How many customers ?segment= means right now. */
export const GET = voucherAdminRoute(async ({ request }) => {
  const segment = request.nextUrl.searchParams.get('segment')
  if (!isSegment(segment)) return refuse(400, 'Choose a group of customers.')
  return NextResponse.json({ count: await countSegment(segment) })
})

/** Finds a customer. A POST, so that names, emails and phone numbers stay out of URL logs. */
export const POST = voucherAdminRoute(async ({ request }) => {
  const { q } = await readBody(request)
  if (typeof q !== 'string' || q.trim().length < 3) return refuse(400, 'Enter at least 3 characters.')
  return NextResponse.json({ customers: (await findCustomers(q)).slice(0, 20) })
})
