import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { readBody, refuse, voucherAdminRoute } from '@/lib/vouchers/admin-route'
import { checkBooklet } from '@/lib/vouchers/booklet'
import { saveBooklet } from '@/lib/vouchers/booklet-server'
import { isUuid } from '@/lib/vouchers/campaign'

export const dynamic = 'force-dynamic'

/** Switches a booklet on or off with {is_active} alone; otherwise replaces it and its vouchers. */
export const PATCH = voucherAdminRoute<{ id: string }>(async ({ request, params }) => {
  if (!isUuid(params.id)) return refuse(404, 'Booklet not found.')
  const body = await readBody(request)

  if (typeof body.is_active === 'boolean' && Object.keys(body).length === 1) {
    const { data, error } = await supabaseAdmin
      .from('voucher_booklets').update({ is_active: body.is_active }).eq('id', params.id).select('id').maybeSingle()
    if (error) throw error
    return data ? NextResponse.json({ id: params.id }) : refuse(404, 'Booklet not found.')
  }

  const checked = checkBooklet(body)
  if (!checked.ok) return refuse(400, checked.error, { field: checked.field })
  const saved = await saveBooklet(params.id, checked.value)
  if (!saved.ok) return refuse(400, saved.error, { field: 'slots' })
  return saved.id ? NextResponse.json({ id: saved.id }) : refuse(404, 'Booklet not found.')
})

export const DELETE = voucherAdminRoute<{ id: string }>(async ({ params }) => {
  if (!isUuid(params.id)) return refuse(404, 'Booklet not found.')
  const { data, error } = await supabaseAdmin.from('voucher_booklets').delete().eq('id', params.id).select('id')
  if (error?.code === '23503') {
    return refuse(409, 'This booklet has been issued, so it cannot be deleted. Switch it off to stop new ones.')
  }
  if (error) throw error
  if (!data?.length) return refuse(404, 'Booklet not found.')
  return NextResponse.json({ deleted: true })
})
