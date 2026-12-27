import { isRefundableStatus } from '@/lib/refunds/refund-math'
import { NextResponse } from 'next/server'
import { listAddresses } from '@/lib/account/address-routes'
import { customerAdminRoute, customerChangeRoute, loadCustomer, ok } from '@/lib/customers/admin-route'
import { checkCustomerChanges, staffAccountError } from '@/lib/customers/console'
import { hasPermission } from '@/lib/get-user-permissions'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { refuse } from '@/lib/vouchers/admin-route'
import { loadWallet } from '@/lib/vouchers/wallet-server'

type Params = { id: string }

/** Everything the customer panel shows. */
export const GET = customerAdminRoute<Params>(async ({ params: { id }, perms }) => {
  const customer = await loadCustomer(id)
  if (!customer) return refuse(404, 'This customer no longer exists.')
  // ponytail: the latest 1000 of each, the API's own limit. Add paging if a customer ever passes that.
  const [profile, addresses, ledger, wallet, orders, actions, tiers] = await Promise.all([
    supabaseAdmin.from('profiles').select('internal_notes').eq('id', id).maybeSingle(),
    listAddresses(id),
    supabaseAdmin.from('loyalty_transactions').select('id, order_id, points, type, note, created_at').eq('user_id', id).order('created_at', { ascending: false }),
    loadWallet(id),
    // `pending` is a checkout that was opened and never paid, not an order.
    supabaseAdmin.from('orders').select('id, short_ref, created_at, status, order_type, total_amount, refunded_amount, refund_status, stripe_session_id')
      .eq('user_id', id).neq('status', 'pending').order('created_at', { ascending: false }),
    supabaseAdmin.from('customer_admin_actions').select('id, action, detail, actor_email, created_at').eq('customer_id', id).order('created_at', { ascending: false }),
    supabaseAdmin.from('loyalty_tiers').select('id, name').order('threshold'),
  ])
  for (const { error } of [profile, ledger, orders, actions, tiers]) if (error) throw error
  return NextResponse.json({
    customer, notes: profile.data?.internal_notes ?? '', addresses, ledger: ledger.data, wallet,
    // The same orders the Refunds page can find
    orders: orders.data?.map(({ stripe_session_id, ...order }) => ({ ...order, refundable: !!stripe_session_id && isRefundableStatus(order.status) })),
    actions: actions.data, tiers: tiers.data, locked: staffAccountError(perms.role, customer.staff_role),
  })
})

/** Name, phone, staff notes, suspension or tier. The change and its audit row are saved together. */
export const PATCH = customerChangeRoute<Params>(async ({ params: { id }, perms, body }) => {
  const checked = checkCustomerChanges(body)
  if (!checked.ok) return refuse(400, checked.error)
  if (checked.changes.tier !== undefined && !hasPermission(perms, 'Loyalty')) return refuse(403, 'You need the Loyalty Points permission to change a tier.')
  const { error } = await supabaseAdmin.rpc('admin_update_customer', {
    p_customer: id, p_actor: perms.userId ?? null, p_actor_email: perms.email, p_changes: checked.changes, p_reason: checked.reason,
  })
  // The tier was deleted while the panel was open.
  if (error?.code === '23503') return refuse(409, 'That tier no longer exists. Refresh and choose another.')
  if (error) throw error
  return ok()
})
