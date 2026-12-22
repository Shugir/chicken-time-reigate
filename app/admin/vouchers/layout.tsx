import { ReactNode } from 'react'
import { getUserPermissions, hasPermission } from '@/lib/get-user-permissions'
import { VOUCHERS_PERMISSION } from '@/lib/vouchers/admin-route'
import AccessDenied from '@/components/admin/access-denied'

export default async function VouchersLayout({ children }: { children: ReactNode }) {
  const perms = await getUserPermissions()
  if (!perms || !hasPermission(perms, VOUCHERS_PERMISSION)) return <AccessDenied />
  return <>{children}</>
}
