import { NextRequest, NextResponse } from 'next/server'
import { voucherUser } from '@/lib/vouchers/request'
import { emailSignupVoucher, ensureSignupVoucher } from '@/lib/vouchers/signup'

export const dynamic = 'force-dynamic'

/**
 * Called by the storefront when a new customer's session first appears. Safe to repeat: it
 * issues one voucher and sends one email per account, and does nothing for older accounts.
 */
export async function POST(request: NextRequest) {
  try {
    const user = await voucherUser(request)
    if (!user) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 })
    const issued = await ensureSignupVoucher(user)
    if (issued) await emailSignupVoucher(user)
    return NextResponse.json({ issued })
  } catch (err) {
    console.error('Welcome voucher error:', err)
    return NextResponse.json({ issued: false }, { status: 500 })
  }
}
