import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { validateAddressInput } from '@/lib/account/address-book'
import {
  ADDRESS_COLUMNS,
  listAddresses,
  makeOnlyDefault,
  ownAddress,
  promoteAfterDelete,
  signedInUserId,
} from '@/lib/account/address-routes'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

/**
 * Edit one address, or make it the default.
 *
 * Another customer's id answers 404 — the same as an id that does not exist — so the
 * route never confirms that somebody else's address is real.
 */
export async function PATCH(request: NextRequest, ctx: Ctx) {
  const userId = await signedInUserId(request)
  if (!userId) return NextResponse.json({ error: 'Sign in to change an address' }, { status: 401 })

  const { id } = await ctx.params
  const existing = await ownAddress(userId, id)
  if (!existing) return NextResponse.json({ error: 'Address not found' }, { status: 404 })

  const body = (await request.json().catch(() => null)) ?? {}

  // Setting the default is allowed on its own, without resending the whole address.
  const wantsDefault = typeof body.is_default === 'boolean' ? body.is_default : undefined
  const hasFields = ['address_line1', 'city', 'postcode', 'label', 'phone', 'recipient_name', 'address_line2', 'county', 'delivery_notes']
    .some((field) => body[field] !== undefined)

  if (hasFields) {
    const current = existing as Record<string, unknown>
    const pick = (key: string) => body[key] ?? current[key]
    const merged = {
      label: pick('label') as string | null,
      recipient_name: pick('recipient_name') as string | null,
      phone: pick('phone') as string | null,
      address_line1: pick('address_line1') as string | null,
      address_line2: pick('address_line2') as string | null,
      city: pick('city') as string | null,
      county: pick('county') as string | null,
      postcode: pick('postcode') as string | null,
      delivery_notes: pick('delivery_notes') as string | null,
    }
    const validated = validateAddressInput(merged)
    if (!validated.ok) return NextResponse.json({ error: validated.error }, { status: 400 })

    const { error } = await supabaseAdmin
      .from('customer_addresses')
      .update({
        label: validated.value.label,
        recipient_name: validated.value.recipient_name,
        phone: validated.value.phone,
        address_line1: validated.value.address_line1,
        address_line2: validated.value.address_line2,
        city: validated.value.city,
        county: validated.value.county,
        postcode: validated.value.postcode,
        delivery_notes: validated.value.delivery_notes,
      })
      .eq('id', id)
      .eq('user_id', userId)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  }

  if (wantsDefault === true) {
    const ok = await makeOnlyDefault(userId, id)
    if (!ok) return NextResponse.json({ error: 'Could not set the default address' }, { status: 500 })
  }

  const { data } = await supabaseAdmin
    .from('customer_addresses')
    .select(ADDRESS_COLUMNS)
    .eq('id', id)
    .eq('user_id', userId)
    .maybeSingle()

  return NextResponse.json({ address: data })
}

/** Delete one address; if it was the default, the most recent survivor becomes it. */
export async function DELETE(request: NextRequest, ctx: Ctx) {
  const userId = await signedInUserId(request)
  if (!userId) return NextResponse.json({ error: 'Sign in to remove an address' }, { status: 401 })

  const { id } = await ctx.params
  const before = await listAddresses(userId)
  const existing = before.find((row) => (row as unknown as { id: string }).id === id)
  if (!existing) return NextResponse.json({ error: 'Address not found' }, { status: 404 })

  const { error } = await supabaseAdmin
    .from('customer_addresses')
    .delete()
    .eq('id', id)
    .eq('user_id', userId)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  await promoteAfterDelete(userId, before, id)

  return NextResponse.json({ deleted: id })
}
