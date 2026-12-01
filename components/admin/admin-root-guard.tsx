import { ReactNode } from 'react'
import { getUserPermissions } from '@/lib/get-user-permissions'
import { adminEntryDecision } from '@/lib/admin/entry-access'
import AccessDenied from '@/components/admin/access-denied'

/**
 * Gates the admin *index* (the Menu Manager) server-side.
 *
 * Every other admin route is guarded by its own layout; /admin had none, so a staff
 * member without MenuManager ran the page, which called .filter on the 403 error body and
 * threw. Deciding here means the page never mounts for them, and they get the shared
 * AccessDenied instead — with a link to their own board when they are a driver.
 */
export default async function AdminRootGuard({ children }: { children: ReactNode }) {
  const perms = await getUserPermissions()
  const decision = adminEntryDecision(perms)
  if (decision.type === 'denied') return <AccessDenied back={decision.back} />
  return <>{children}</>
}
