import { NextRequest, NextResponse } from 'next/server'
import { quoteVouchers } from '@/lib/vouchers/checkout'
import { refusalResponse } from '@/lib/vouchers/refusals'
import { readVoucherBasket } from '@/lib/vouchers/request'

export const dynamic = 'force-dynamic'

/**
 * What vouchers would save on this basket, or exactly why they do not apply. Takes the same
 * fields as POST /api/checkout, reprices everything, and holds nothing: checkout runs the
 * same checks again. `vouchers: [{code}]` answers 200 with one result per code, each either
 * a quote or a refusal with a `reason`. A single `voucher_code`, from a page loaded before
 * orders could take several, gets its result as the whole response: 422, or 429 after 5 wrong codes.
 */
export async function POST(request: NextRequest) {
  try {
    const basket = await readVoucherBasket(request)
    if (!basket.ok) return basket.response
    const single = basket.vouchers.length === 0 ? [''] : basket.vouchers.map((v) => v.code)
    const results = await quoteVouchers(single, basket.input)
    if (!basket.several) {
      const [result] = results
      if (result.ok) return NextResponse.json({ valid: true, ...result.quote })
      const { body, init } = refusalResponse(result.refusal)
      return NextResponse.json(body, init)
    }
    return NextResponse.json({
      vouchers: basket.vouchers.length === 0 ? [] : results.map((r) => (r.ok ? { valid: true, ...r.quote } : { ...refusalResponse(r.refusal).body, code: r.code })),
    })
  } catch (err) {
    console.error('Voucher validation error:', err)
    return NextResponse.json({ error: 'Could not check that voucher. Please try again.' }, { status: 500 })
  }
}
