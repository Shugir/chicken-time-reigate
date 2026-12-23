import { supabaseAdmin } from '@/lib/supabase-admin'
import { parseVoucherCode } from './code'
import { voucherPhoneKey } from './identity'
import type { InspectedVoucher, VoucherCustomer } from './inspect'

const COLUMNS = 'id, code, status, max_uses, uses_count, valid_from, expires_at, claimed_at, created_at, assigned_user_id, ' +
  'voucher_campaigns(*), voucher_batches(batch_name), ' +
  'voucher_redemptions(id, order_id, state, discount_pence, source_channel, reserved_until, redeemed_at, created_at, orders(short_ref, status, total_amount))'
const LIMIT = 50

/** Customers by name, email or UK phone number. */
export async function findCustomers(query: string): Promise<VoucherCustomer[]> {
  const phone = voucherPhoneKey(query)
  const { data, error } = await supabaseAdmin.rpc('voucher_find_customers',
    phone ? { p_phone_digits: phone.slice(-10) } : { p_text: query.trim() })
  if (error) throw error
  return (data ?? []) as VoucherCustomer[]
}

async function withOwners(rows: Omit<InspectedVoucher, 'owner'>[]): Promise<InspectedVoucher[]> {
  const ids = [...new Set(rows.flatMap((r) => r.assigned_user_id ?? []))]
  const { data, error } = ids.length
    ? await supabaseAdmin.rpc('voucher_find_customers', { p_ids: ids })
    : { data: [], error: null }
  if (error) throw error
  const owners = new Map(((data ?? []) as VoucherCustomer[]).map((c) => [c.user_id, c]))
  return rows.map((row) => ({ ...row, owner: owners.get(row.assigned_user_id ?? '') ?? null }))
}

export async function loadVoucher(code: string): Promise<InspectedVoucher | null> {
  const { data, error } = await supabaseAdmin.from('vouchers').select(COLUMNS).eq('code', code).is('deleted_at', null).maybeSingle()
  if (error) throw error
  return data ? (await withOwners([data as unknown as InspectedVoucher]))[0] : null
}

/** Vouchers by code, or everything belonging to (or spent by) whoever the search finds. */
export async function lookUpVouchers(query: string): Promise<{ vouchers: InspectedVoucher[]; customers: VoucherCustomer[] }> {
  const code = parseVoucherCode(query)
  if (code) {
    const voucher = await loadVoucher(code)
    return { vouchers: voucher ? [voucher] : [], customers: [] }
  }

  const customers = await findCustomers(query)
  const phone = voucherPhoneKey(query)
  // A paper voucher spent as a guest has no owner, only the phone number on the order.
  const spent = phone
    ? await supabaseAdmin.from('voucher_redemptions').select('voucher_id').eq('phone_key', phone).order('created_at', { ascending: false }).limit(LIMIT)
    : { data: [], error: null }
  if (spent.error) throw spent.error

  const newest = () => supabaseAdmin.from('vouchers').select(COLUMNS).is('deleted_at', null).order('created_at', { ascending: false }).limit(LIMIT)
  const [owned, used] = await Promise.all([
    customers.length ? newest().in('assigned_user_id', customers.map((c) => c.user_id)) : { data: [], error: null },
    spent.data?.length ? newest().in('id', spent.data.map((r) => r.voucher_id)) : { data: [], error: null },
  ])
  if (owned.error || used.error) throw owned.error ?? used.error
  const rows = [...(owned.data ?? []), ...(used.data ?? [])] as unknown as InspectedVoucher[]
  return { vouchers: await withOwners([...new Map(rows.map((r) => [r.id, r])).values()]), customers }
}
