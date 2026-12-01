import { ReactNode } from 'react'
import { getUserPermissions } from '@/lib/get-user-permissions'
import PermissionsProvider from '@/components/admin/permissions-provider'
import AdminRootGuard from '@/components/admin/admin-root-guard'

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const perms = await getUserPermissions()
  return (
    <PermissionsProvider email={perms?.email ?? ''} permissions={perms?.permissions ?? []} isOwner={perms?.isOwner ?? false}>
      {/* Nested routes are gated by their own layouts; /admin itself needs one too, or a
          menu-less account runs Menu Manager and crashes on the 403 body. */}
      <AdminRootGuard>
        {/* pt-14: the phone/tablet top bar from AdminSidebar; lg+: the fixed 240px sidebar.
            overflow-x-clip keeps a wide child from widening the page: wide tables scroll
            inside their own container instead of pushing the whole layout sideways. */}
        <div className="pt-14 lg:pt-0 pl-0 lg:pl-60 min-h-screen bg-zinc-950 overflow-x-clip">
          {children}
        </div>
      </AdminRootGuard>
    </PermissionsProvider>
  )
}
