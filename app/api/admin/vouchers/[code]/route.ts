import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { readBody, refuse, voucherAdminRoute, voucherOwnerRoute } from '@/lib/vouchers/admin-route'
import { parseVoucherCode } from '@/lib/vouchers/code'
import { deleteRecord } from '@/lib/vouchers/delete-server'
import { VOUCHER_ACTIONS } from '@/lib/vouchers/inspect'
import { loadVoucher } from '@/lib/vouchers/inspect-server'

export const dynamic = 'force-dynamic'

export const GET = voucherAdminRoute<{ code: string }>(async ({ params }) => {
  const code = parseVoucherCode(params.code)
  const voucher = code && (await loadVoucher(code))
  return voucher ? NextResponse.json({ voucher }) : refuse(404, 'Voucher not found.')
})

/** One support override: {action: 'extend' | 'add_use' | 'pause' | 'resume' | 'revoke'}. */
export const PATCH = voucherAdminRoute<{ code: string }>(async ({ request, params }) => {
  const code = parseVoucherCode(params.code)
  if (!code) return refuse(404, 'Voucher not found.')
  const { action: asked } = await readBody(request)
  const action = VOUCHER_ACTIONS.find((a) => a === asked)
  if (!action) return refuse(400, 'Unknown action.')
  const { error } = await supabaseAdmin.rpc('adjust_voucher', { p_code: code, p_action: action })
  if (error?.code === 'VC001') return refuse(404, 'Voucher not found.')
  if (error?.code === 'VA003') return refuse(409, 'This voucher was revoked, which cannot be undone.')
  if (error) throw error
  const voucher = await loadVoucher(code)
  return voucher ? NextResponse.json({ voucher }) : refuse(404, 'Voucher not found.')
})

/** Owners and admins only. Archived instead of removed when it was used on an order. */
export const DELETE = voucherOwnerRoute<{ code: string }>(async ({ params }) => deleteRecord('voucher', params.code))
