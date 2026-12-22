import { supabaseAdmin } from '@/lib/supabase-admin'
import { assessVoucher, VOUCHER_COLUMNS, type VoucherQuote, type VoucherQuoteInput, type VoucherRow } from './checkout'
import { refusalResponse } from './refusals'
import { benefitLabel, groupWallet, type VoucherWallet, type WalletRow } from './wallet'

export async function loadWallet(userId: string): Promise<VoucherWallet> {
  const [vouchers, redemptions] = await Promise.all([
    supabaseAdmin
      .from('vouchers')
      .select('id, code, status, valid_from, expires_at, max_uses, uses_count, voucher_campaigns(customer_title, customer_subtitle, offer_type, discount_pence, discount_percent, min_order_pence, applicable_deal_ids, order_channel)')
      .eq('assigned_user_id', userId),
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
  | { eligible: true; discountPence: VoucherQuote['discountPence'] }
  | { eligible: false; error: string }
)

/** Every usable voucher in the wallet judged against this basket, biggest saving first. */
export async function assessWallet(input: VoucherQuoteInput & { userId: string }): Promise<PickerVoucher[]> {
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
  const rows = ((data ?? []) as unknown as VoucherRow[]).filter((v) => v.uses_count < v.max_uses)
  const picks = await Promise.all(rows.map(async (row): Promise<PickerVoucher> => {
    const result = await assessVoucher(row, input)
    const about = {
      code: row.code, title: row.voucher_campaigns.customer_title,
      benefit: benefitLabel(row.voucher_campaigns), expiresAt: row.expires_at,
    }
    return result.ok
      ? { ...about, eligible: true, discountPence: result.quote.discountPence }
      : { ...about, eligible: false, error: refusalResponse(result.refusal).body.error }
  }))
  const saving = (pick: PickerVoucher) => (pick.eligible ? pick.discountPence : 0)
  return picks.sort((a, b) => saving(b) - saving(a))
}
