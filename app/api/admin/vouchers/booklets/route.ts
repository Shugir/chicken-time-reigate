import { NextResponse } from 'next/server'
import { readBody, refuse, voucherAdminRoute } from '@/lib/vouchers/admin-route'
import { checkBooklet } from '@/lib/vouchers/booklet'
import { loadBooklets, saveBooklet } from '@/lib/vouchers/booklet-server'

export const dynamic = 'force-dynamic'

export const GET = voucherAdminRoute(async () => NextResponse.json({ booklets: await loadBooklets() }))

export const POST = voucherAdminRoute(async ({ request }) => {
  const checked = checkBooklet(await readBody(request))
  if (!checked.ok) return refuse(400, checked.error, { field: checked.field })
  const saved = await saveBooklet(null, checked.value)
  if (!saved.ok) return refuse(400, saved.error, { field: 'slots' })
  return NextResponse.json({ id: saved.id }, { status: 201 })
})
