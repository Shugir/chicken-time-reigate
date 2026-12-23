import { voucherOwnerRoute } from '@/lib/vouchers/admin-route'
import { deleteRecord } from '@/lib/vouchers/delete-server'

export const dynamic = 'force-dynamic'

/** Owners and admins only. Archived instead of removed when any of its codes was used on an order. */
export const DELETE = voucherOwnerRoute<{ id: string }>(async ({ params }) => deleteRecord('batch', params.id))
