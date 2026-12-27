import { chooseDefault, formatAddressLines, validateAddressInput } from '@/lib/account/address-book'
import { findDuplicate, listAddresses, makeOnlyDefault } from '@/lib/account/address-routes'
import { customerChangeRoute, ok, recordDone } from '@/lib/customers/admin-route'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { refuse } from '@/lib/vouchers/admin-route'

/** Add a delivery address for a customer. */
export const POST = customerChangeRoute<{ id: string }>(async ({ params: { id }, perms, body }) => {
  const checked = validateAddressInput(body)
  if (!checked.ok) return refuse(400, checked.error)
  const address = checked.value
  if (await findDuplicate(id, address.address_line1, address.postcode)) return refuse(409, 'This customer already has that address.')

  const existingCount = (await listAddresses(id)).length
  // Added plain first: the database allows only one default at a time.
  const { data, error } = await supabaseAdmin.from('customer_addresses').insert({ ...address, user_id: id, is_default: false }).select('id').single()
  if (error) throw error
  await recordDone(perms, id, 'address_added', { to: formatAddressLines(address).join(', ') })
  if (chooseDefault({ existingCount, requested: address.is_default }) && !(await makeOnlyDefault(id, data.id))) {
    return refuse(500, 'The address was added, but could not be made the default.')
  }
  return ok({}, 201)
})
