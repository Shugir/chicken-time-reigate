// Who may open /ops, the combined Kitchen + Dispatch app, and which boards they see.
//
// The same permissions the standalone screens already use, nothing new: the Kitchen
// board needs `Kitchen` (app/kitchen/layout.tsx, requireKitchen), the Dispatch board
// needs `Fleet` (app/api/admin/dispatch). Owners hold both. Pure, so every branch is
// tested without cookies or Supabase.

export type OpsView = 'kitchen' | 'dispatch'

export interface OpsPermissions {
  permissions: readonly string[]
  isOwner: boolean
}

export type OpsAccess =
  | { status: 401 }
  | { status: 403 }
  | { status: 200; views: OpsView[] }

const VIEW_PERMISSION: Record<OpsView, string> = { kitchen: 'Kitchen', dispatch: 'Fleet' }
const ORDER: OpsView[] = ['kitchen', 'dispatch']

export function opsAccess(perms: OpsPermissions | null): OpsAccess {
  if (!perms) return { status: 401 }
  const views = ORDER.filter((v) => perms.isOwner || perms.permissions.includes(VIEW_PERMISSION[v]))
  return views.length ? { status: 200, views } : { status: 403 }
}

/** The board to open: the one asked for when allowed, otherwise the first allowed. */
export function initialOpsView(views: readonly OpsView[], requested: string | string[] | undefined): OpsView {
  const want = Array.isArray(requested) ? requested[0] : requested
  return views.find((v) => v === want) ?? views[0]
}
