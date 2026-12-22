import { NextResponse } from 'next/server'
import { readBody, refuse, voucherAdminRoute } from '@/lib/vouchers/admin-route'
import { checkIssueRequest } from '@/lib/vouchers/issuing'
import { issueBatch, loadBatches } from '@/lib/vouchers/issuing-server'

export const dynamic = 'force-dynamic'

export const GET = voucherAdminRoute(async () => NextResponse.json({ batches: await loadBatches() }))

/** Issues the codes. Emails are only queued here; the browser then calls [id]/send. */
export const POST = voucherAdminRoute(async ({ request, perms }) => {
  const checked = checkIssueRequest(await readBody(request), new Date())
  if (!checked.ok) return refuse(400, checked.error)
  const issued = await issueBatch(checked.value, perms.userId ?? null)
  if (!issued.ok) return refuse(issued.status, issued.error)
  const [batch] = await loadBatches(issued.batchId)
  return NextResponse.json({ batch }, { status: 201 })
})
