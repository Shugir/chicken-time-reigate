import { NextRequest, NextResponse } from 'next/server'
import { voucherUser } from '@/lib/vouchers/request'
import { ensureSignupVoucher } from '@/lib/vouchers/signup'
import { loadWallet } from '@/lib/vouchers/wallet-server'

export const dynamic = 'force-dynamic'

/** The signed-in customer's vouchers in four groups, and what they have saved so far. */
export async function GET(request: NextRequest) {
  try {
    const user = await voucherUser(request)
    if (!user) return NextResponse.json({ error: 'Sign in to see your vouchers.' }, { status: 401 })
    // So a brand-new customer who opens the wallet straight away does not find it empty.
    await ensureSignupVoucher(user)
    return NextResponse.json(await loadWallet(user.id))
  } catch (err) {
    console.error('Voucher wallet error:', err)
    return NextResponse.json({ error: 'Could not load your vouchers. Please try again.' }, { status: 500 })
  }
}
