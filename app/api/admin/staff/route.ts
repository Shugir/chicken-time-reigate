import { NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import type { User } from '@supabase/supabase-js'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { sendStaffAddedEmail } from '@/lib/email'
import {
  ALREADY_STAFF_MESSAGE,
  effectivePermissions,
  escalationError,
  isStaffRole,
  ownerRoleError,
  permissionsForRole,
  portalForRole,
} from '@/lib/staff/promote'

export const dynamic = 'force-dynamic'

type StaffAdmin =
  | { ok: true; user: User; role: string; permissions: string[] }
  | { ok: false; status: 401 | 403 }

async function getStaffAdminUser(): Promise<StaffAdmin> {
  const cookieStore = await cookies()
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { cookies: { getAll: () => cookieStore.getAll(), setAll: () => {} } },
  )
  const { data: { user } } = await supabase.auth.getUser()
  if (!user?.email) return { ok: false, status: 401 }
  const { data: perms } = await supabaseAdmin
    .from('staff_permissions')
    .select('role, permissions')
    .eq('email', user.email)
    .maybeSingle()
  if (perms?.role !== 'owner' && perms?.role !== 'admin') return { ok: false, status: 403 }
  return { ok: true, user, role: perms.role, permissions: effectivePermissions(perms.role, (perms.permissions as string[]) ?? []) }
}

function denied(status: 401 | 403) {
  return NextResponse.json({ error: status === 401 ? 'Unauthorized' : 'Forbidden' }, { status })
}

/** The auth account for this email, or null. Paged: listUsers has no email filter. */
async function findAuthUserByEmail(email: string): Promise<User | null> {
  for (let page = 1; ; page++) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 1000 })
    if (error) throw error
    const hit = data.users.find((u) => u.email?.toLowerCase() === email)
    if (hit) return hit
    if (data.users.length < 1000) return null
  }
}

export async function GET(request: NextRequest) {
  const auth = await getStaffAdminUser()
  if (!auth.ok) return denied(auth.status)

  const q    = request.nextUrl.searchParams.get('q')?.trim() ?? ''
  const role = request.nextUrl.searchParams.get('role')?.trim() ?? ''

  let dbQuery = supabaseAdmin
    .from('staff_permissions')
    .select('*')
    .order('created_at', { ascending: true })

  if (q)    dbQuery = dbQuery.ilike('email', `%${q}%`)
  if (role) dbQuery = dbQuery.eq('role', role)

  const { data, error } = await dbQuery

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json(data ?? [])
}

export async function POST(request: NextRequest) {
  const auth = await getStaffAdminUser()
  if (!auth.ok) return denied(auth.status)

  const { email, role, permissions, confirmPromote } = await request.json()

  if (!email) return NextResponse.json({ error: 'email is required' }, { status: 400 })

  const normalEmail = String(email).trim().toLowerCase()

  // Already staff (or owner): never re-invite or overwrite from here.
  const { data: existingStaff } = await supabaseAdmin
    .from('staff_permissions')
    .select('id')
    .eq('email', normalEmail)
    .maybeSingle()
  if (existingStaff) return NextResponse.json({ error: ALREADY_STAFF_MESSAGE }, { status: 409 })

  let authUser: User | null
  try {
    authUser = await findAuthUserByEmail(normalEmail)
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }

  if (authUser) {
    return promoteCustomer(auth, authUser, normalEmail, role, permissions, confirmPromote === true)
  }

  const blocked = ownerRoleError(auth.role, role)
  if (blocked) return NextResponse.json({ error: blocked }, { status: 403 })

  const { data: authData, error: authError } = await supabaseAdmin.auth.admin.inviteUserByEmail(normalEmail)

  if (authError) {
    return NextResponse.json({ error: authError.message }, { status: 400 })
  }

  // Insert permissions record
  const { data, error } = await supabaseAdmin
    .from('staff_permissions')
    .insert({
      email:       normalEmail,
      role:        role        ?? 'staff',
      permissions: permissions ?? [],
      user_id:     authData.user.id,
    })
    .select()
    .single()

  if (error) {
    // Roll back auth user creation
    await supabaseAdmin.auth.admin.deleteUser(authData.user.id)
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  return NextResponse.json(data, { status: 201 })
}

/**
 * An email that already has a customer account (auth user, no staff row) is upgraded in
 * place: the auth user, password, profile and orders are untouched, only a staff row (and
 * for drivers a drivers row) is added. Without confirmPromote nothing changes.
 */
async function promoteCustomer(
  caller: Extract<StaffAdmin, { ok: true }>,
  customer: User,
  email: string,
  rawRole: unknown,
  rawPermissions: unknown,
  confirmed: boolean,
) {
  const role = rawRole ?? 'staff'
  if (!isStaffRole(role)) return NextResponse.json({ error: 'Unknown role' }, { status: 400 })
  const requested = Array.isArray(rawPermissions) ? rawPermissions.filter((p): p is string => typeof p === 'string') : []

  const blocked = escalationError(caller, role, requested)
  if (blocked) return NextResponse.json({ error: blocked }, { status: 403 })

  const { data: profile } = await supabaseAdmin
    .from('profiles')
    .select('full_name, phone')
    .eq('id', customer.id)
    .maybeSingle()
  const meta = customer.user_metadata ?? {}
  const customerName: string | null = profile?.full_name || meta.full_name || meta.name || null

  if (!confirmed) {
    return NextResponse.json({ code: 'EXISTING_CUSTOMER', customerName, email }, { status: 409 })
  }

  const { data: staffRow, error: staffError } = await supabaseAdmin
    .from('staff_permissions')
    .insert({
      email,
      role,
      permissions: permissionsForRole(role, requested),
      user_id:     customer.id,
    })
    .select()
    .single()
  if (staffError) return NextResponse.json({ error: staffError.message }, { status: 500 })

  if (role === 'driver') {
    const { data: driver } = await supabaseAdmin
      .from('drivers')
      .select('id')
      .eq('user_id', customer.id)
      .maybeSingle()
    const { error: driverError } = driver
      ? await supabaseAdmin.from('drivers').update({ is_active: true }).eq('id', driver.id)
      : await supabaseAdmin.from('drivers').insert({
          name:      customerName ?? email.split('@')[0],
          phone:     profile?.phone ?? null,
          user_id:   customer.id,
          is_active: true,
        })
    if (driverError) {
      // Undo only what this request added; the customer account is never touched.
      await supabaseAdmin.from('staff_permissions').delete().eq('id', staffRow.id)
      return NextResponse.json({ error: driverError.message }, { status: 500 })
    }
  }

  const portal = portalForRole(role)
  await sendStaffAddedEmail(email, {
    name:        customerName,
    roleLabel:   role.charAt(0).toUpperCase() + role.slice(1),
    portalLabel: portal.label,
    portalPath:  portal.path,
  })

  return NextResponse.json({ ...staffRow, promoted: true }, { status: 201 })
}
