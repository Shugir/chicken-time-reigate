import AccessDenied from '@/components/admin/access-denied'
import AdminSidebar from '@/components/admin/admin-sidebar'
import { PrintClient } from '@/components/admin/vouchers/PrintClient'
import { getUserPermissions, hasPermission } from '@/lib/get-user-permissions'
import { VOUCHERS_PERMISSION } from '@/lib/vouchers/admin-route'

/** The sheets themselves come from /api/admin/vouchers/batches/[id]/print, which checks again. */
export default async function VoucherPrintPage({ params }: { params: Promise<{ batchId: string }> }) {
  const perms = await getUserPermissions()
  if (!perms || !hasPermission(perms, VOUCHERS_PERMISSION)) return <AccessDenied />
  const { batchId } = await params
  return (
    <div className="min-h-screen bg-zinc-950 text-white">
      <AdminSidebar />
      <main className="min-w-0"><PrintClient batchId={batchId} /></main>
    </div>
  )
}
