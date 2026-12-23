import { NextResponse, type NextRequest } from 'next/server'
import { getUserPermissions, hasPermission, isOwnerOrAdmin, type UserPermissions } from '@/lib/get-user-permissions'

export const VOUCHERS_PERMISSION = 'Vouchers'

/**
 * Wraps every /api/admin/vouchers/** handler, so none can be written without the staff
 * check. Owners always pass; other staff need the Vouchers permission. Whatever a handler
 * throws becomes a plain 500, with the detail kept in the server log.
 */
export function voucherAdminRoute<P = Record<string, never>>(
  handler: (args: { request: NextRequest; params: P; perms: UserPermissions }) => Promise<Response>,
) {
  return async (request: NextRequest, context: { params: Promise<P> }): Promise<Response> => {
    const perms = await getUserPermissions()
    if (!perms) return NextResponse.json({ error: 'Sign in as staff' }, { status: 401 })
    if (!hasPermission(perms, VOUCHERS_PERMISSION)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    try {
      return await handler({ request, params: await context?.params, perms })
    } catch (err) {
      console.error('Voucher admin request failed', request.method, err)
      return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 })
    }
  }
}

/** As voucherAdminRoute, for owners and admins only: a manager with the permission gets a 403. */
export const voucherOwnerRoute = <P = Record<string, never>>(handler: Parameters<typeof voucherAdminRoute<P>>[0]) =>
  voucherAdminRoute<P>(async (args) =>
    isOwnerOrAdmin(args.perms) ? handler(args) : refuse(403, 'Only an owner or admin can delete vouchers.'))

export const refuse = (status: number, error: string, extra: Record<string, unknown> = {}) =>
  NextResponse.json({ error, ...extra }, { status })

/** The JSON body as an object; an empty one when it is missing or malformed. */
export async function readBody(request: NextRequest): Promise<Record<string, unknown>> {
  const body: unknown = await request.json().catch(() => null)
  return body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : {}
}
