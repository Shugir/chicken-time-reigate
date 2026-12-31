import type { ReactNode } from 'react'
import type { Metadata } from 'next'
import { getUserPermissions } from '@/lib/get-user-permissions'
import { opsAccess } from '@/lib/ops/access'
import { pwaLayoutMetadata } from '@/lib/pwa/layout-metadata'
import AccessDenied from '@/components/admin/access-denied'
import PermissionsProvider from '@/components/admin/permissions-provider'

/** CT Kitchen: its own manifest (scope /ops). */
export function generateMetadata(): Promise<Metadata> {
  return pwaLayoutMetadata('kitchen')
}

// Same staff check as /kitchen: the proxy already sent anyone signed out to /sign-in.
export default async function OpsLayout({ children }: { children: ReactNode }) {
  const perms = await getUserPermissions()
  const access = opsAccess(perms)
  // No way back to the admin from here: CT Kitchen only ever shows the kitchen and dispatch.
  if (access.status !== 200 || !perms) return <AccessDenied back={null} app="/ops" />
  return (
    <PermissionsProvider email={perms.email} permissions={perms.permissions} isOwner={perms.isOwner}>
      {children}
    </PermissionsProvider>
  )
}
