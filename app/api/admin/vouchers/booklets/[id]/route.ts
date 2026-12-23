import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { readBody, refuse, voucherAdminRoute, voucherOwnerRoute } from '@/lib/vouchers/admin-route'
import { checkBooklet } from '@/lib/vouchers/booklet'
import { saveBooklet } from '@/lib/vouchers/booklet-server'
import { isUuid } from '@/lib/vouchers/campaign'
import { deleteRecord } from '@/lib/vouchers/delete-server'

export const dynamic = 'force-dynamic'

/** Switches a booklet on or off with {is_active} alone; otherwise replaces it and its vouchers. */
export const PATCH = voucherAdminRoute<{ id: string }>(async ({ request, params }) => {
  if (!isUuid(params.id)) return refuse(404, 'Booklet not found.')
  const body = await readBody(request)

  if (typeof body.is_active === 'boolean' && Object.keys(body).length === 1) {
    const { data, error } = await supabaseAdmin
      .from('voucher_booklets').update({ is_active: body.is_active }).eq('id', params.id).is('deleted_at', null).select('id').maybeSingle()
    if (error) throw error
    return data ? NextResponse.json({ id: params.id }) : refuse(404, 'Booklet not found.')
  }

  const checked = checkBooklet(body)
  if (!checked.ok) return refuse(400, checked.error, { field: checked.field })
  const saved = await saveBooklet(params.id, checked.value)
  if (!saved.ok) return refuse(400, saved.error, { field: 'slots' })
  return saved.id ? NextResponse.json({ id: saved.id }) : refuse(404, 'Booklet not found.')
})

/** Owners and admins only. Archived instead of removed when any of its codes was used on an order. */
export const DELETE = voucherOwnerRoute<{ id: string }>(async ({ params }) => deleteRecord('booklet', params.id))
