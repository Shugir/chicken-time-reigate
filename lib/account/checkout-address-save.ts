// Writing a signed-in customer's address book from a completed checkout.
//
// Everything here is best-effort: a checkout that has already created its Stripe session
// must never fail because an address could not be filed. Each write is awaited so it
// cannot outlive the serverless invocation, but a failure is logged and swallowed.

import { supabaseAdmin } from '@/lib/supabase-admin'
import { addressBookSaveFromOrder } from './checkout-address'
import { findDuplicate } from './address-routes'

type OrderForAddress = Parameters<typeof addressBookSaveFromOrder>[0]

/**
 * Save the profile contact and, for a delivery order, the address.
 *
 * The profile is updated field by field and only with values that exist, so a checkout
 * without a phone number never blanks a phone the customer saved earlier.
 */
export async function saveCheckoutContactAndAddress(
  userId: string,
  order: OrderForAddress,
): Promise<{ saved: boolean; deduplicated: boolean }> {
  const payload = addressBookSaveFromOrder(order)
  if (!payload) return { saved: false, deduplicated: false }

  if (Object.keys(payload.contact).length > 0) {
    // Read-then-write rather than upsert: the trigger creates the row at sign-up, and an
    // upsert with only two columns would replace the rest of the profile with nulls.
    const { data: profile } = await supabaseAdmin
      .from('profiles')
      .select('id')
      .eq('id', userId)
      .maybeSingle()

    // The write result is checked, not ignored: a refused update (a missing policy, say)
    // used to fail silently and left the customer with no name at the next checkout.
    const written = profile
      ? await supabaseAdmin.from('profiles').update(payload.contact).eq('id', userId)
      : await supabaseAdmin.from('profiles').insert({ id: userId, ...payload.contact })
    if (written.error) {
      console.error('Checkout: profile contact save failed (order unaffected)', written.error.message)
    }
  }

  if (!payload.address) return { saved: true, deduplicated: false }

  const address = { ...payload.address, label: 'Home' }
  const duplicate = await findDuplicate(userId, address.address_line1, address.postcode)
  if (duplicate) {
    // The same house, ordered again: refresh it rather than add a copy.
    const { error } = await supabaseAdmin
      .from('customer_addresses')
      .update({ ...address, label: duplicate.label })
      .eq('id', duplicate.id)
      .eq('user_id', userId)
    if (error) console.error('Checkout: address refresh failed (order unaffected)', error.message)
    return { saved: true, deduplicated: true }
  }

  const { data: existing } = await supabaseAdmin
    .from('customer_addresses')
    .select('id')
    .eq('user_id', userId)
    .limit(1)

  const isFirst = !existing || existing.length === 0
  const { error: insertError } = await supabaseAdmin
    .from('customer_addresses')
    .insert({ ...address, user_id: userId, is_default: isFirst })
  if (insertError) {
    console.error('Checkout: address save failed (order unaffected)', insertError.message)
  }

  return { saved: true, deduplicated: false }
}

/** Non-blocking wrapper: never throws into the checkout response. */
export async function saveCheckoutAddressSafely(userId: string | null, order: OrderForAddress): Promise<void> {
  if (!userId) return
  try {
    await saveCheckoutContactAndAddress(userId, order)
  } catch (error) {
    console.error('Checkout: address book save failed (order unaffected)', error)
  }
}
