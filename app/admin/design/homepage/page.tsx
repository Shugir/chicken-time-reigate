import AdminSidebar from '@/components/admin/admin-sidebar'
import AccessDenied from '@/components/admin/access-denied'
import { HomepageClient } from '@/components/admin/homepage/HomepageClient'
import { getUserPermissions, hasPermission } from '@/lib/get-user-permissions'
import { DESIGN_PAGE_PERMISSION } from '@/lib/staff/promote'

export default async function HomepageDesignPage() {
  const perms = await getUserPermissions()
  if (!perms || !hasPermission(perms, DESIGN_PAGE_PERMISSION)) return <AccessDenied />
  return (
    <div className="min-h-screen bg-zinc-950 text-white">
      <AdminSidebar />
      <main className="min-w-0">
        <HomepageClient />
      </main>
    </div>
  )
}
