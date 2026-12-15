import { ReactNode } from 'react'
import type { Metadata } from 'next'
import { pwaLayoutMetadata } from '@/lib/pwa/layout-metadata'
import { getUserPermissions, hasPermission } from '@/lib/get-user-permissions'
import { loadActiveBooster } from '@/lib/pricing/price-booster-server'
import { describeBooster } from '@/lib/pricing/price-booster'
import PriceBoosterAlert, { PriceBoosterProvider } from '@/components/admin/price-booster-alert'
import PermissionsProvider from '@/components/admin/permissions-provider'
import AdminRootGuard from '@/components/admin/admin-root-guard'

/** CT Admin: its own manifest (scope /admin) in place of the storefront's. */
export function generateMetadata(): Promise<Metadata> {
  return pwaLayoutMetadata('admin')
}

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const perms = await getUserPermissions()
  const booster = perms ? await loadActiveBooster() : null
  return (
    <PermissionsProvider email={perms?.email ?? ''} permissions={perms?.permissions ?? []} isOwner={perms?.isOwner ?? false}>
      {/* Nested routes are gated by their own layouts; /admin itself needs one too, or a
          menu-less account runs Menu Manager and crashes on the 403 body. */}
      <AdminRootGuard>
        {/* pt-14: the phone/tablet top bar from AdminSidebar; lg+: the fixed 240px sidebar.
            overflow-x-clip keeps a wide child from widening the page: wide tables scroll
            inside their own container instead of pushing the whole layout sideways. */}
        <div className="pt-14 lg:pt-0 pl-0 lg:pl-60 min-h-screen bg-zinc-950 overflow-x-clip">
          <PriceBoosterProvider booster={booster && perms ? { label: describeBooster(booster, new Date()), canManage: hasPermission(perms, 'PriceBooster') } : null}>
            <PriceBoosterAlert />
            {children}
          </PriceBoosterProvider>
        </div>
      </AdminRootGuard>
    </PermissionsProvider>
  )
}
