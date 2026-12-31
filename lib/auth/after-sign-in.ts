// Where a person lands after signing in, so each installed app stays in its own area.
//
// All four apps share /sign-in. The proxy sends a signed-out visitor there with the page
// they opened as `next`, which is the only thing that says which app they are in.
import type { PwaAppKey } from '@/lib/pwa/apps'

export type StaffApp = Exclude<PwaAppKey, 'customer'>

const AREAS: Record<string, StaffApp> = { admin: 'admin', ops: 'kitchen', kitchen: 'kitchen', driver: 'driver' }

const pathOf = (next: string) => new URL(next, 'http://x').pathname

/** The staff app a safe `next` path belongs to, or null for a public page. */
export function staffAppOf(next: string | null): StaffApp | null {
  if (!next) return null
  const area = pathOf(next).split('/')[1]
  return Object.hasOwn(AREAS, area) ? AREAS[area] : null
}

export interface SignedIn {
  /** Already through safeNextPath. */
  next: string | null
  isStaff: boolean
  isDriver: boolean
  /** Signing in inside an installed app rather than a browser tab. */
  installed?: boolean
}

export function afterSignIn({ next, isStaff, isDriver, installed = false }: SignedIn): string {
  const app = staffAppOf(next)
  if (!isStaff) return next && !app ? next : '/account'
  // The admin app opens on /admin (Menu Manager), which not every admin may see.
  if (next && app) return /^\/admin\/?$/.test(pathOf(next)) ? '/admin/redirect' : next
  // An installed app with no staff page behind it is the customer app: stay on the public site.
  if (installed) return next ?? '/account'
  return isDriver ? '/driver/dashboard' : '/admin/redirect'
}
