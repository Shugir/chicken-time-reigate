import { NextResponse, type NextRequest } from 'next/server'
import { signedInUserId } from '@/lib/account/address-routes'
import { setMarketingOptIn } from '@/lib/marketing/consent'

export const dynamic = 'force-dynamic'

/** The signed-in customer's own choice about marketing email. Body: {optIn: boolean}. */
export async function PUT(request: NextRequest) {
  const userId = await signedInUserId(request)
  if (!userId) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 })
  const body = await request.json().catch(() => null)
  if (typeof body?.optIn !== 'boolean') return NextResponse.json({ error: 'Choose on or off.' }, { status: 400 })
  try {
    await setMarketingOptIn(userId, body.optIn, 'account')
    return NextResponse.json({ optIn: body.optIn })
  } catch (err) {
    console.error('Marketing preference not saved', userId, err)
    return NextResponse.json({ error: 'Could not save that. Please try again.' }, { status: 500 })
  }
}
