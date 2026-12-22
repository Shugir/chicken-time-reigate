import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { readBody, refuse, voucherAdminRoute } from '@/lib/vouchers/admin-route'
import { isUuid } from '@/lib/vouchers/campaign'

export const dynamic = 'force-dynamic'

/** Makes {campaign_id} the one signup welcome offer, or removes it with null. */
export const PUT = voucherAdminRoute(async ({ request }) => {
  const { campaign_id: id } = await readBody(request)
  if (id !== null && !isUuid(id)) return refuse(400, 'Choose a campaign.')
  const { error } = await supabaseAdmin.rpc('set_signup_offer', { p_campaign_id: id })
  if (error?.code === 'VA004') return refuse(409, 'That campaign is switched off or no longer exists.')
  if (error?.code === '23505') return refuse(409, 'Someone else just changed the welcome offer. Refresh and try again.')
  if (error) throw error
  return NextResponse.json({ signup_campaign_id: id })
})
