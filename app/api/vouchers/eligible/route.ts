import { NextRequest, NextResponse } from 'next/server'
import { readVoucherBasket } from '@/lib/vouchers/request'
import { assessWallet } from '@/lib/vouchers/wallet-server'

export const dynamic = 'force-dynamic'

/**
 * The customer's own usable vouchers judged against this basket, for the checkout picker.
 * No attempt limit: it only ever looks at codes already in the caller's wallet.
 */
export async function POST(request: NextRequest) {
  try {
    const basket = await readVoucherBasket(request)
    if (!basket.ok) return basket.response
    const { userId } = basket.input
    if (!userId) return NextResponse.json({ error: 'Sign in to see your vouchers.' }, { status: 401 })
    return NextResponse.json({ vouchers: await assessWallet({ ...basket.input, userId }) })
  } catch (err) {
    console.error('Voucher picker error:', err)
    return NextResponse.json({ error: 'Could not load your vouchers. Please try again.' }, { status: 500 })
  }
}
