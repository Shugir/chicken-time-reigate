import { NextRequest, NextResponse } from 'next/server'
import { quoteVoucher } from '@/lib/vouchers/checkout'
import { refusalResponse } from '@/lib/vouchers/refusals'
import { readVoucherBasket } from '@/lib/vouchers/request'

export const dynamic = 'force-dynamic'

/**
 * What a voucher would save on this basket, or exactly why it does not apply. Takes the
 * same fields as POST /api/checkout, reprices everything, and holds nothing: checkout runs
 * the same checks again. Refusals are 422 with a `reason`; 429 after 5 wrong codes.
 */
export async function POST(request: NextRequest) {
  try {
    const basket = await readVoucherBasket(request)
    if (!basket.ok) return basket.response
    const result = await quoteVoucher(basket.input)
    if (!result.ok) {
      const { body: refusal, init } = refusalResponse(result.refusal)
      return NextResponse.json(refusal, init)
    }
    return NextResponse.json({ valid: true, ...result.quote })
  } catch (err) {
    console.error('Voucher validation error:', err)
    return NextResponse.json({ error: 'Could not check that voucher. Please try again.' }, { status: 500 })
  }
}
