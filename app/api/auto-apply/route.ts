import { NextRequest, NextResponse } from 'next/server'
import { loadFlashDeal } from '@/lib/checkout/flash-deal'

export const dynamic = 'force-dynamic'

/** The flash deal checkout will take off a basket with this food subtotal, or null. */
export async function GET(request: NextRequest) {
  const subtotal = Number(request.nextUrl.searchParams.get('subtotal'))
  if (!Number.isFinite(subtotal) || subtotal <= 0) return NextResponse.json({ promo: null })
  try {
    return NextResponse.json({ promo: await loadFlashDeal(subtotal) })
  } catch (err) {
    console.error('Flash deal lookup error:', err)
    return NextResponse.json({ error: 'Could not check for flash deals.' }, { status: 500 })
  }
}
