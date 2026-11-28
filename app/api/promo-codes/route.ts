import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { toCustomerVouchers } from '@/lib/promo-codes/vouchers'

export const dynamic = 'force-dynamic'

export async function GET() {
  const { data, error } = await supabaseAdmin
    .from('promotions')
    .select('code, promo_type, discount_type, discount_value, min_order_amount')
    .eq('is_active', true)
    // Only vouchers are offers a customer can type at checkout. AUTO_APPLY and
    // REWARD promotions have no code by design, and used to render here as blank
    // cards with a duplicated (empty) React key.
    .eq('promo_type', 'VOUCHER')
    .not('code', 'is', null)
    .neq('code', '')
    .order('code', { ascending: true })

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json(toCustomerVouchers(data ?? []))
}
