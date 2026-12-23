import { supabaseAdmin } from '@/lib/supabase-admin'
import { findVouchers, priceVouchers, VOUCHER_COLUMNS, type VoucherQuoteInput, type VoucherRow } from './checkout'
import { refusalMessage } from './refusals'
import { benefitLabel, groupWallet, type VoucherWallet, type WalletRow } from './wallet'

export async function loadWallet(userId: string): Promise<VoucherWallet> {
  const [vouchers, redemptions] = await Promise.all([
    supabaseAdmin
      .from('vouchers')
      .select('id, code, status, valid_from, expires_at, max_uses, uses_count, voucher_campaigns(customer_title, customer_subtitle, offer_type, discount_pence, discount_percent, min_order_pence, applicable_deal_ids, applicable_item_ids, order_channel)')
      .eq('assigned_user_id', userId)
      .is('deleted_at', null),
    // By customer, not by voucher: a paper code spent while signed in is a saving too.
    supabaseAdmin.from('voucher_redemptions').select('discount_pence').eq('user_id', userId).eq('state', 'redeemed'),
  ])
  if (vouchers.error) throw vouchers.error
  if (redemptions.error) throw redemptions.error
  return {
    ...groupWallet((vouchers.data ?? []) as unknown as WalletRow[], Date.now()),
    totalSavedPence: (redemptions.data ?? []).reduce((sum, r) => sum + r.discount_pence, 0),
  }
}

export type PickerVoucher = { code: string; title: string; benefit: string; expiresAt: string } & (
  | { eligible: true; discountPence: number }
  | { eligible: false; error: string }
)

/**
 * Every usable voucher in the wallet that is not on the order yet, judged against this basket
 * and the vouchers already `chosen`, biggest saving first.
 */
export async function assessWallet(input: VoucherQuoteInput & { userId: string }, chosen: string[] = []): Promise<PickerVoucher[]> {
  const now = new Date().toISOString()
  const { data, error } = await supabaseAdmin
    .from('vouchers')
    .select(VOUCHER_COLUMNS)
    .eq('assigned_user_id', input.userId)
    .eq('status', 'active')
    .lte('valid_from', now)
    .gt('expires_at', now)
    .order('expires_at', { ascending: true })
  if (error) throw error
  const rows = ((data ?? []) as unknown as VoucherRow[]).filter((v) => v.uses_count < v.max_uses && !chosen.includes(v.code))
  const found = await findVouchers(chosen, input)
  const priced = await priceVouchers(found.flatMap((f) => (f.ok ? [f.voucher] : [])), input)
  // Only those that work: a refused one must not hold a place, or block another.
  const onOrder = found.flatMap((f) => (f.ok && priced.get(f.voucher.code)?.ok ? [f.voucher] : []))
  const total = (results: Awaited<ReturnType<typeof priceVouchers>>) =>
    [...results.values()].reduce((sum, r) => sum + (r.ok ? r.quote.discountPence : 0), 0)
  const before = total(await priceVouchers(onOrder, input))
  const picks = await Promise.all(rows.map(async (row): Promise<PickerVoucher> => {
    const together = await priceVouchers([...onOrder, row], input)
    const result = together.get(row.code)!
    // What the whole order gains, as one voucher can leave another less to take off.
    const extra = total(together) - before
    const about = {
      code: row.code, title: row.voucher_campaigns.customer_title,
      benefit: benefitLabel(row.voucher_campaigns), expiresAt: row.expires_at,
    }
    if (result.ok && extra > 0) return { ...about, eligible: true, discountPence: extra }
    return { ...about, eligible: false, error: refusalMessage(result.ok ? { reason: 'no_benefit' } : result.refusal) }
  }))
  const saving = (pick: PickerVoucher) => (pick.eligible ? pick.discountPence : 0)
  return picks.sort((a, b) => saving(b) - saving(a))
}
