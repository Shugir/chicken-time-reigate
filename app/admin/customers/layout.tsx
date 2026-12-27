import type { ReactNode } from 'react'
import AccessDenied from '@/components/admin/access-denied'
import { getUserPermissions, hasPermission } from '@/lib/get-user-permissions'
import { CUSTOMERS_PERMISSION } from '@/lib/staff/promote'

// The same permission as its API
export default async function CustomersLayout({ children }: { children: ReactNode }) {
  const perms = await getUserPermissions()
  if (!perms || !hasPermission(perms, CUSTOMERS_PERMISSION)) return <AccessDenied />
  return <>{children}</>
}
