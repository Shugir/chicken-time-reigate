import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { getUserPermissions, hasPermission } from '@/lib/get-user-permissions'

export const dynamic = 'force-dynamic'

/**
 * The single knob the Kitchen Display owns. Deliberately narrow: the kitchen gets
 * to switch manual acceptance on and off, not to edit prices or opening hours,
 * so this route can never be a back door into the rest of store_settings.
 */
export async function GET() {
  const perms = await getUserPermissions()
  if (!perms || !hasPermission(perms, 'Kitchen')) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const { data, error } = await supabaseAdmin
    .from('store_settings')
    .select('auto_accept_orders')
    .eq('id', 1)
    .single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ auto_accept_orders: data?.auto_accept_orders ?? false })
}

export async function PATCH(request: NextRequest) {
  const perms = await getUserPermissions()
  if (!perms || !hasPermission(perms, 'Kitchen')) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const body = await request.json().catch(() => null)
  if (!body || typeof body.auto_accept_orders !== 'boolean') {
    return NextResponse.json({ error: 'auto_accept_orders must be true or false' }, { status: 400 })
  }

  const { data, error } = await supabaseAdmin
    .from('store_settings')
    .update({ auto_accept_orders: body.auto_accept_orders })
    .eq('id', 1)
    .select('auto_accept_orders')
    .single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ auto_accept_orders: data?.auto_accept_orders ?? false })
}
