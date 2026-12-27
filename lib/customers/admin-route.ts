import { NextResponse, type NextRequest } from 'next/server'
import { getUserPermissions, hasPermission, type UserPermissions } from '@/lib/get-user-permissions'
import { CUSTOMERS_PERMISSION } from '@/lib/staff/promote'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { isUuid } from '@/lib/vouchers/campaign'
import { readBody, refuse } from '@/lib/vouchers/admin-route'
import { staffAccountError, type ActionDetail, type CustomerRow } from './console'

interface RouteArgs<P> { request: NextRequest; params: P; perms: UserPermissions }

/**
 * Wraps every /api/admin/customers/** handler, so none can be written without the staff check. `also` is a second
 * permission the route needs. Whatever a handler throws becomes a plain 500, with the detail kept in the server log.
 */
export function customerAdminRoute<P = Record<string, never>>(handler: (args: RouteArgs<P>) => Promise<Response>, also?: string) {
  return async (request: NextRequest, context: { params: Promise<P> }): Promise<Response> => {
    const perms = await getUserPermissions()
    if (!perms) return refuse(401, 'Sign in as staff')
    if (!hasPermission(perms, CUSTOMERS_PERMISSION) || (also && !hasPermission(perms, also))) return refuse(403, 'Forbidden')
    try {
      return await handler({ request, params: await context?.params, perms })
    } catch (err) {
      console.error('Customer admin request failed', request.method, err)
      return refuse(500, 'Something went wrong. Please try again.')
    }
  }
}

/** As customerAdminRoute, for changing one customer: they must exist, and a staff account needs an owner or admin. */
export function customerChangeRoute<P extends { id: string }>(
  handler: (args: RouteArgs<P> & { customer: CustomerRow; body: Record<string, unknown> }) => Promise<Response>, also?: string,
) {
  return customerAdminRoute<P>(async (args) => {
    const customer = await loadCustomer(args.params.id)
    if (!customer) return refuse(404, 'This customer no longer exists.')
    const refused = staffAccountError(args.perms.role, customer.staff_role)
    if (refused) return refuse(403, refused)
    return handler({ ...args, customer, body: await readBody(args.request) })
  }, also)
}

export async function loadCustomer(id: string): Promise<CustomerRow | null> {
  if (!isUuid(id)) return null
  const { data, error } = await supabaseAdmin.rpc('admin_customer_directory', { p_id: id })
  if (error) throw error
  return (data as CustomerRow[])[0] ?? null
}

/** Who did what. Profile, suspension and tier changes write their own row, inside admin_update_customer. */
export async function recordAction(perms: UserPermissions, customerId: string | null, action: string, detail: ActionDetail | Record<string, unknown> = {}) {
  const { error } = await supabaseAdmin.from('customer_admin_actions')
    .insert({ customer_id: customerId, actor_id: perms.userId ?? null, actor_email: perms.email, action, detail })
  if (error) throw error
}

/** For a change already made: telling staff it failed would have them do it twice. */
export const recordDone = (...args: Parameters<typeof recordAction>) =>
  recordAction(...args).catch((err) => console.error('Customer change was not recorded', args[1], args[2], err))

export const ok = (body: Record<string, unknown> = {}, status = 200) => NextResponse.json({ ok: true, ...body }, { status })
