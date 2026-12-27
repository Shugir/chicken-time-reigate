import { NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { ownerAccountError, ownerRoleError } from '@/lib/staff/promote'

export const dynamic = 'force-dynamic'

async function getStaffAdmin() {
  const cookieStore = await cookies()
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { cookies: { getAll: () => cookieStore.getAll(), setAll: () => {} } },
  )
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const { data: perms } = await supabaseAdmin
    .from('staff_permissions')
    .select('role')
    .eq('email', user.email!)
    .maybeSingle()
  return (perms?.role === 'owner' || perms?.role === 'admin') ? { role: perms.role as string } : null
}

/** The staff member being changed, or the response to send when `callerRole` may not change them. */
async function getTarget(callerRole: string, id: string): Promise<{ email: string } | NextResponse> {
  const { data, error } = await supabaseAdmin
    .from('staff_permissions')
    .select('email, role')
    .eq('id', id)
    .maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!data) return NextResponse.json({ error: 'Staff member not found' }, { status: 404 })
  const blocked = ownerAccountError(callerRole, data.role)
  if (blocked) return NextResponse.json({ error: blocked }, { status: 403 })
  return { email: data.email }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const caller = await getStaffAdmin()
  if (!caller) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const { id } = await params
  const { role, permissions } = await request.json()

  const blocked = ownerRoleError(caller.role, role)
  if (blocked) return NextResponse.json({ error: blocked }, { status: 403 })

  const target = await getTarget(caller.role, id)
  if (target instanceof NextResponse) return target

  const update: Record<string, unknown> = {}
  if (role        !== undefined) update.role        = role
  if (permissions !== undefined) update.permissions = permissions

  const { data, error } = await supabaseAdmin
    .from('staff_permissions')
    .update(update)
    .eq('id', id)
    .select()
    .single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  return NextResponse.json(data)
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const caller = await getStaffAdmin()
  if (!caller) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const { id } = await params

  // Read before deleting: the email finds the auth user below.
  const target = await getTarget(caller.role, id)
  if (target instanceof NextResponse) return target

  const { error } = await supabaseAdmin
    .from('staff_permissions')
    .delete()
    .eq('id', id)

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // Delete auth user if found
  if (target.email) {
    const { data: { users } } = await supabaseAdmin.auth.admin.listUsers({ perPage: 1000 })
    const authUser = users.find((u) => u.email === target.email)
    if (authUser) await supabaseAdmin.auth.admin.deleteUser(authUser.id)
  }

  return new NextResponse(null, { status: 204 })
}
