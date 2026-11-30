// Shared behaviour for the address-book routes: who is asking, what they may touch, and
// the two rules that have to hold everywhere — one default per customer, and a default
// that is replaced automatically when it is deleted.

import { createServerClient } from '@supabase/ssr'
import type { NextRequest } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { addressKey, promotionAfterDelete, sortAddresses } from '@/lib/account/address-book'

export const ADDRESS_COLUMNS =
  'id, user_id, label, recipient_name, phone, address_line1, address_line2, city, county, postcode, delivery_notes, is_default, created_at, updated_at'

/**
 * The signed-in user, or null. Accepts the browser's session cookie (what the account
 * hub sends) and a `Authorization: Bearer <token>` header (what a direct API caller
 * sends), so neither client has to pretend to be the other.
 */
export async function signedInUserId(request: NextRequest): Promise<string | null> {
  const bearer = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim()
  if (bearer) {
    const client = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        global: { headers: { Authorization: `Bearer ${bearer}` } },
        cookies: { getAll() { return [] }, setAll() {} },
      },
    )
    const { data } = await client.auth.getUser(bearer)
    if (data.user?.id) return data.user.id
  }

  const client = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll() {},
      },
    },
  )
  const { data } = await client.auth.getUser()
  return data.user?.id ?? null
}

/** One row belonging to this user, or null. An id owned by someone else reads as missing. */
export async function ownAddress(userId: string, id: string) {
  const { data } = await supabaseAdmin
    .from('customer_addresses')
    .select(ADDRESS_COLUMNS)
    .eq('id', id)
    .eq('user_id', userId)
    .maybeSingle()
  return data ?? null
}

export async function listAddresses(userId: string) {
  const { data } = await supabaseAdmin
    .from('customer_addresses')
    .select(ADDRESS_COLUMNS)
    .eq('user_id', userId)
    .order('updated_at', { ascending: false })
  return sortAddresses((data ?? []) as { is_default: boolean; updated_at: string }[])
}

/** The row with this street and postcode, if the customer already saved it. */
export type DuplicateAddress = { id: string; label: string; address_line1: string; postcode: string }

export async function findDuplicate(userId: string, line1: string, postcode: string): Promise<DuplicateAddress | null> {
  const existing = (await listAddresses(userId)) as unknown as DuplicateAddress[]
  const key = addressKey(line1, postcode)
  return existing.find((row) => addressKey(row.address_line1, row.postcode) === key) ?? null
}

/**
 * Makes `id` the default for this user, clearing the old one first: the partial unique
 * index allows only one, so the order of the two writes matters.
 */
export async function makeOnlyDefault(userId: string, id: string): Promise<boolean> {
  const { error: clearError } = await supabaseAdmin
    .from('customer_addresses')
    .update({ is_default: false })
    .eq('user_id', userId)
    .eq('is_default', true)
  if (clearError) return false

  const { error } = await supabaseAdmin
    .from('customer_addresses')
    .update({ is_default: true })
    .eq('id', id)
    .eq('user_id', userId)
  return !error
}

/** After a delete: promote the most recent survivor if the deleted row held the default. */
export async function promoteAfterDelete(userId: string, remainingBeforeDelete: unknown[], deletedId: string) {
  const rows = remainingBeforeDelete as { id: string; is_default: boolean; updated_at: string }[]
  const promote = promotionAfterDelete(rows, deletedId)
  if (!promote) return
  await supabaseAdmin
    .from('customer_addresses')
    .update({ is_default: true })
    .eq('id', promote)
    .eq('user_id', userId)
}
