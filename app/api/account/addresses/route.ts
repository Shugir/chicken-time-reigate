import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { chooseDefault, validateAddressInput } from '@/lib/account/address-book'
import { resolveContact } from '@/lib/account/resolve-contact'
import {
  ADDRESS_COLUMNS,
  findDuplicate,
  listAddresses,
  makeOnlyDefault,
  signedInUserId,
} from '@/lib/account/address-routes'

export const dynamic = 'force-dynamic'

/**
 * The customer's address book and the contact details that go with it.
 *
 * 401 when signed out, so nothing about a customer is reachable without their session.
 */
export async function GET(request: NextRequest) {
  const userId = await signedInUserId(request)
  if (!userId) return NextResponse.json({ error: 'Sign in to see your addresses' }, { status: 401 })

  const [{ data: profile }, addresses, { data: lastOrder }, { data: authUser }] = await Promise.all([
    supabaseAdmin.from('profiles').select('full_name, phone').eq('id', userId).maybeSingle(),
    listAddresses(userId),
    // The last order the customer actually placed: the fallback when the profile was
    // never filled in, which is the common case (nothing wrote phone until now).
    supabaseAdmin
      .from('orders')
      .select('customer_name, customer_phone')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabaseAdmin.auth.admin.getUserById(userId),
  ])

  // Each field walks profile -> sign-up metadata -> last order, so a null profile phone
  // no longer hides a name or number that is already known.
  const contact = resolveContact({
    profile: profile as { full_name: string | null; phone: string | null } | null,
    metadata: (authUser?.user?.user_metadata ?? null) as Record<string, unknown> | null,
    lastOrder: lastOrder as { customer_name: string | null; customer_phone: string | null } | null,
    email: authUser?.user?.email ?? null,
  })

  return NextResponse.json({
    contact,
    // Default first, then most recently updated.
    addresses,
  })
}

export async function POST(request: NextRequest) {
  const userId = await signedInUserId(request)
  if (!userId) return NextResponse.json({ error: 'Sign in to save an address' }, { status: 401 })

  const body = await request.json().catch(() => null)
  const validated = validateAddressInput((body ?? {}) as Record<string, unknown>)
  if (!validated.ok) return NextResponse.json({ error: validated.error }, { status: 400 })
  const value = validated.value

  // The same street and postcode is the same address: refresh it rather than add a copy.
  const existing = await findDuplicate(userId, value.address_line1, value.postcode)
  if (existing) {
    const id = (existing as { id: string }).id
    const { data, error } = await supabaseAdmin
      .from('customer_addresses')
      .update({
        label: value.label,
        recipient_name: value.recipient_name,
        phone: value.phone,
        address_line1: value.address_line1,
        address_line2: value.address_line2,
        city: value.city,
        county: value.county,
        postcode: value.postcode,
        delivery_notes: value.delivery_notes,
      })
      .eq('id', id)
      .eq('user_id', userId)
      .select(ADDRESS_COLUMNS)
      .single()
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    if (value.is_default) await makeOnlyDefault(userId, id)
    return NextResponse.json({ address: { ...data, is_default: value.is_default || (data as { is_default: boolean }).is_default }, deduplicated: true })
  }

  const count = (await listAddresses(userId)).length
  const isDefault = chooseDefault({ existingCount: count, requested: value.is_default })

  const { data, error } = await supabaseAdmin
    .from('customer_addresses')
    .insert({ ...value, user_id: userId, is_default: isDefault })
    .select(ADDRESS_COLUMNS)
    .single()

  if (error) {
    // The unique index refused a second default: let the explicit request through by
    // clearing the old default and retrying exactly once.
    if (error.code === '23505' && isDefault) {
      const cleared = await makeOnlyDefault(userId, '')
      if (cleared) {
        const retry = await supabaseAdmin
          .from('customer_addresses')
          .insert({ ...value, user_id: userId, is_default: true })
          .select(ADDRESS_COLUMNS)
          .single()
        if (!retry.error) return NextResponse.json({ address: retry.data }, { status: 201 })
      }
    }
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  return NextResponse.json({ address: data }, { status: 201 })
}
