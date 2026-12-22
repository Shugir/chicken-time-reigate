import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { RATE_LIMITED, voucherAttemptKeys } from '@/lib/vouchers/checkout'
import { parseVoucherCode } from '@/lib/vouchers/code'
import { refusalForClaim, refusalResponse, type VoucherRefusal } from '@/lib/vouchers/refusals'
import { voucherUser } from '@/lib/vouchers/request'

export const dynamic = 'force-dynamic'

/**
 * Moves an unassigned paper voucher into the signed-in customer's wallet. Shares its check
 * digit and attempt limit with checkout, so it cannot be used to guess codes either.
 */
export async function POST(request: NextRequest) {
  const refuse = (refusal: VoucherRefusal) => {
    const { body, init } = refusalResponse(refusal)
    return NextResponse.json(body, init)
  }
  try {
    const user = await voucherUser(request)
    if (!user) return NextResponse.json({ error: 'Sign in to claim a voucher.' }, { status: 401 })

    const body = await request.json().catch(() => null)
    const code = parseVoucherCode(typeof body?.code === 'string' ? body.code : null)
    if (!code) return refuse({ reason: 'invalid_code' })

    const attempt = await supabaseAdmin.rpc('begin_voucher_attempt', { p_keys: voucherAttemptKeys(user.id, request.headers) })
    if (attempt.error) throw attempt.error
    if (!attempt.data) return refuse(RATE_LIMITED)

    const { error } = await supabaseAdmin.rpc('claim_voucher', { p_code: code, p_user_id: user.id })
    let refusal = error ? refusalForClaim(error.code) : null
    if (refusal?.reason === 'in_use') {
      // The database gives one answer for "spent" and "held by a checkout right now".
      const { data } = await supabaseAdmin.from('vouchers').select('uses_count, max_uses').eq('code', code).maybeSingle()
      if (data && data.uses_count >= data.max_uses) refusal = { reason: 'used_up' }
    }
    if (error && !refusal) throw error
    // A guesser learns something from these two, so the attempt stays counted.
    if (refusal?.reason !== 'not_found' && refusal?.reason !== 'wrong_account') {
      await supabaseAdmin.rpc('clear_voucher_attempt', { p_attempt_id: attempt.data })
    }
    return refusal ? refuse(refusal) : NextResponse.json({ claimed: true, code })
  } catch (err) {
    console.error('Voucher claim error:', err)
    return NextResponse.json({ error: 'Could not claim that voucher. Please try again.' }, { status: 500 })
  }
}
