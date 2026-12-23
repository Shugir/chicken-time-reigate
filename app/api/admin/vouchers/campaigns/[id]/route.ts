import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { readBody, refuse, voucherAdminRoute, voucherOwnerRoute } from '@/lib/vouchers/admin-route'
import { checkCampaign, isUuid } from '@/lib/vouchers/campaign'
import { deleteRecord } from '@/lib/vouchers/delete-server'

export const dynamic = 'force-dynamic'

/** Switches a campaign on or off with {is_active} alone; otherwise replaces all its rules. */
export const PATCH = voucherAdminRoute<{ id: string }>(async ({ request, params }) => {
  if (!isUuid(params.id)) return refuse(404, 'Campaign not found.')
  const body = await readBody(request)

  let update: Record<string, unknown>
  if (typeof body.is_active === 'boolean' && Object.keys(body).length === 1) {
    update = { is_active: body.is_active }
  } else {
    const checked = checkCampaign(body)
    if (!checked.ok) return refuse(400, checked.error, { field: checked.field })
    update = { ...checked.value }
  }

  const { data, error } = await supabaseAdmin
    .from('voucher_campaigns').update(update).eq('id', params.id).is('deleted_at', null)
    .select('*, vouchers(count)').is('vouchers.deleted_at', null).maybeSingle()
  if (error?.code === '23505') {
    return refuse(409, 'Another campaign is now the signup welcome offer. Remove that one first, then switch this back on.')
  }
  if (error?.code === '23503') return refuse(400, 'That item no longer exists.', { field: 'free_item_id' })
  if (error) throw error
  if (!data) return refuse(404, 'Campaign not found.')
  const { vouchers, ...campaign } = data
  return NextResponse.json({ campaign: { ...campaign, issued: vouchers?.[0]?.count ?? 0 } })
})

/** Owners and admins only. Archived instead of removed when any of its codes was used on an order. */
export const DELETE = voucherOwnerRoute<{ id: string }>(async ({ params }) => deleteRecord('campaign', params.id))
