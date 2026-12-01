// Who may open the admin index (/admin), which *is* the Menu Manager.
//
// The admin layout gates every nested route behind its own layout, but /admin itself has
// no such layout, so a signed-in staff member without MenuManager (a Kitchen-only account,
// a driver) reached the page. It then fetched /api/admin/menu-items, took the 403 body
// `{ error: 'Forbidden' }` for the item list and called `.filter` on it:
// "TypeError: c.filter is not a function". Deciding here, above the page, means the
// crashing page never mounts at all.
//
// Pure — it reads two fields and imports nothing — so the rule is tested without cookies,
// a request or a Supabase client.

/** The slice of UserPermissions this rule reads; satisfies the real type structurally. */
export interface AdminEntryPermissions {
  permissions: readonly string[]
  isOwner: boolean
}

export type AdminEntryDecision =
  | { type: 'menu' }
  | { type: 'denied'; back: string }

/** Same rule as hasPermission() in lib/get-user-permissions: the owner holds everything. */
function can(perms: AdminEntryPermissions, permission: string): boolean {
  return perms.isOwner || perms.permissions.includes(permission)
}

/**
 * `menu`: render the Menu Manager.
 * `denied`: render AccessDenied, linking somewhere that actually helps the visitor —
 * a driver back to their board, a signed-out visitor to sign in.
 */
export function adminEntryDecision(perms: AdminEntryPermissions | null): AdminEntryDecision {
  if (perms && can(perms, 'MenuManager')) return { type: 'menu' }
  if (!perms) return { type: 'denied', back: '/sign-in' }
  if (can(perms, 'Driver')) return { type: 'denied', back: '/driver/dashboard' }
  return { type: 'denied', back: '/admin/dashboard' }
}
