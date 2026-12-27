import { formatAddressLines, validateAddressInput, type NormalizedAddress } from '@/lib/account/address-book'
import { listAddresses, makeOnlyDefault, ownAddress, promoteAfterDelete } from '@/lib/account/address-routes'
import { customerChangeRoute, ok, recordDone } from '@/lib/customers/admin-route'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { isUuid } from '@/lib/vouchers/campaign'
import { refuse } from '@/lib/vouchers/admin-route'

type Params = { id: string; addressId: string }
const oneLine = (address: unknown) => formatAddressLines(address as NormalizedAddress).join(', ')
const gone = () => refuse(404, 'This address no longer exists.')

/** Replace one address with the form's, and make it the default if asked. */
export const PATCH = customerChangeRoute<Params>(async ({ params: { id, addressId }, perms, body }) => {
  const before = isUuid(addressId) ? await ownAddress(id, addressId) : null
  if (!before) return gone()
  const checked = validateAddressInput(body)
  if (!checked.ok) return refuse(400, checked.error)

  const { is_default, ...address } = checked.value
  const { error } = await supabaseAdmin.from('customer_addresses').update(address).eq('id', addressId).eq('user_id', id)
  if (error) throw error
  await recordDone(perms, id, 'address_changed', { from: oneLine(before), to: oneLine(address) })
  if (is_default && !(await makeOnlyDefault(id, addressId))) return refuse(500, 'The address was saved, but could not be made the default.')
  return ok()
})

/** Delete one address. If it was the default, the most recent other one takes over. */
export const DELETE = customerChangeRoute<Params>(async ({ params: { id, addressId }, perms }) => {
  const all = (await listAddresses(id)) as unknown as { id: string }[]
  const before = all.find((a) => a.id === addressId)
  if (!before) return gone()
  const { error } = await supabaseAdmin.from('customer_addresses').delete().eq('id', addressId).eq('user_id', id)
  if (error) throw error
  await recordDone(perms, id, 'address_deleted', { from: oneLine(before) })
  await promoteAfterDelete(id, all, addressId)
  return ok()
})
