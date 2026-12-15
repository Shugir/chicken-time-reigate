import { ReactNode } from 'react'
import type { Metadata } from 'next'
import { pwaLayoutMetadata } from '@/lib/pwa/layout-metadata'
import { getUserPermissions, hasPermission } from '@/lib/get-user-permissions'
import AccessDenied from '@/components/admin/access-denied'
import PermissionsProvider from '@/components/admin/permissions-provider'

/** Installing from /kitchen installs CT Kitchen (the /ops app), not the storefront. */
export function generateMetadata(): Promise<Metadata> {
  return pwaLayoutMetadata('kitchen')
}

export default async function KitchenLayout({ children }: { children: ReactNode }) {
  const perms = await getUserPermissions()
  if (!perms || !hasPermission(perms, 'Kitchen')) {
    return <AccessDenied back="/admin/dashboard" />
  }
  return (
    <PermissionsProvider email={perms.email} permissions={perms.permissions} isOwner={perms.isOwner}>
      {children}
    </PermissionsProvider>
  )
}
