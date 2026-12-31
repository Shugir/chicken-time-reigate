// Pure rules for turning an existing customer account into a staff account.
// The route in app/api/admin/staff/route.ts does the I/O; this file decides.

export const STAFF_ROLES = ['owner', 'admin', 'manager', 'kitchen', 'driver', 'staff'] as const
export type StaffRole = (typeof STAFF_ROLES)[number]

export const ALREADY_STAFF_MESSAGE =
  'This email is already a staff member — edit their role in the staff list instead'

export function isStaffRole(value: unknown): value is StaffRole {
  return typeof value === 'string' && (STAFF_ROLES as readonly string[]).includes(value)
}

/** See Order Management > Orders. */
export const ORDERS_PERMISSION = 'Orders'
/** Move orders along and assign drivers inside Order Management > Orders. */
export const ORDERS_DISPATCH_PERMISSION = 'OrdersDispatch'
/** Customers & Loyalty > Customers: the directory, contact details, suspending and exporting. */
export const CUSTOMERS_PERMISSION = 'Customers'

/** Design Page > HomePage: the homepage picture and products row. */
export const DESIGN_PAGE_PERMISSION = 'DesignPage'

/** What a role always holds, whatever is ticked for them. Owners hold everything. */
const ROLE_GRANTS: Record<string, readonly string[]> = {
  admin: [ORDERS_PERMISSION, ORDERS_DISPATCH_PERMISSION, CUSTOMERS_PERMISSION, DESIGN_PAGE_PERMISSION],
  manager: [DESIGN_PAGE_PERMISSION],
}
export const roleGrants = (role: string): readonly string[] => ROLE_GRANTS[role] ?? []

/** The permissions a staff row really gives. Managing orders includes seeing them. */
export function effectivePermissions(role: string, permissions: string[]): string[] {
  const implied = permissions.includes(ORDERS_DISPATCH_PERMISSION) ? [ORDERS_PERMISSION] : []
  return [...new Set([...permissions, ...implied, ...roleGrants(role)])]
}

export interface Grantor {
  role: string
  permissions: string[]
}

/** Only an owner may give the owner role: the reason to refuse, or null. */
export function ownerRoleError(callerRole: string, role: unknown): string | null {
  return role === 'owner' && callerRole !== 'owner' ? 'Only an owner can make someone an owner' : null
}

/** Only an owner may edit or remove an owner's account: the reason to refuse, or null. */
export function ownerAccountError(callerRole: string, targetRole: string): string | null {
  return targetRole === 'owner' && callerRole !== 'owner' ? 'Only an owner can change or remove an owner' : null
}

/**
 * Why `caller` may not hand out this role/permission set, or null when they may.
 * Owners may grant anything. Anyone else may not create an owner, nor grant a
 * page permission they do not hold themselves.
 */
export function escalationError(caller: Grantor, role: StaffRole, permissions: string[]): string | null {
  if (caller.role === 'owner') return null
  const ownerError = ownerRoleError(caller.role, role)
  if (ownerError) return ownerError
  const extra = permissions.filter((p) => !caller.permissions.includes(p))
  if (extra.length > 0) return `You cannot grant permissions you do not have yourself: ${extra.join(', ')}`
  return null
}

/** The /driver board requires the Driver permission, so a driver role always carries it. */
export function permissionsForRole(role: StaffRole, permissions: string[]): string[] {
  const unique = [...new Set(permissions)]
  if (role === 'driver' && !unique.includes('Driver')) unique.push('Driver')
  return unique
}

/** Where a newly promoted staff member should go after signing in. */
export function portalForRole(role: StaffRole): { label: string; path: string } {
  if (role === 'driver') return { label: 'Driver app', path: '/driver' }
  if (role === 'kitchen') return { label: 'Kitchen display', path: '/kitchen' }
  return { label: 'Staff admin', path: '/admin' }
}
