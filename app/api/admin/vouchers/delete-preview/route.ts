import { refuse, voucherOwnerRoute } from '@/lib/vouchers/admin-route'
import { deleteRecord } from '@/lib/vouchers/delete-server'
import { isDeleteKind } from '@/lib/vouchers/deletion'

export const dynamic = 'force-dynamic'

/** What deleting ?kind= ?ref= would remove and archive, and whether something is in the way. */
export const GET = voucherOwnerRoute(async ({ request }) => {
  const kind = request.nextUrl.searchParams.get('kind')
  if (!isDeleteKind(kind)) return refuse(400, 'Unknown kind.')
  return deleteRecord(kind, request.nextUrl.searchParams.get('ref') ?? '', true)
})
