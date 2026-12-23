import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { CATALOG_DEAL_TYPES } from '@/lib/deal-catalog'
import { readBody, refuse, voucherAdminRoute } from '@/lib/vouchers/admin-route'
import { checkCampaign } from '@/lib/vouchers/campaign'

export const dynamic = 'force-dynamic'

/** Every campaign, plus the live deals and items its rules can point at. */
export const GET = voucherAdminRoute(async () => {
  const [campaigns, deals, items] = await Promise.all([
    supabaseAdmin.from('voucher_campaigns').select('*, vouchers(count)').is('deleted_at', null).is('vouchers.deleted_at', null).order('created_at', { ascending: false }),
    supabaseAdmin.from('deals').select('id, name, price, is_active').in('type', [...CATALOG_DEAL_TYPES]).order('name'),
    supabaseAdmin.from('menu_items').select('id, name, category, price, is_available').order('category').order('name'),
  ])
  const failed = campaigns.error ?? deals.error ?? items.error
  if (failed) throw failed
  return NextResponse.json({
    campaigns: (campaigns.data ?? []).map(({ vouchers, ...c }) => ({ ...c, issued: vouchers?.[0]?.count ?? 0 })),
    deals: deals.data ?? [], items: items.data ?? [],
  })
})

export const POST = voucherAdminRoute(async ({ request }) => {
  const checked = checkCampaign(await readBody(request))
  if (!checked.ok) return refuse(400, checked.error, { field: checked.field })
  const { data, error } = await supabaseAdmin.from('voucher_campaigns').insert(checked.value).select('*').single()
  // The chosen free item was deleted while the form was open.
  if (error?.code === '23503') return refuse(400, 'That item no longer exists.', { field: 'free_item_id' })
  if (error) throw error
  return NextResponse.json({ campaign: { ...data, issued: 0 } }, { status: 201 })
})
