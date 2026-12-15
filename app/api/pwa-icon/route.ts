import { NextResponse, type NextRequest } from 'next/server'
import { parsePwaIconParams } from '@/lib/pwa/apps'
import { pwaIconResponse } from '@/lib/pwa/icon-server'

// GET /api/pwa-icon?app=customer|admin|kitchen|driver&size=192|512&purpose=any|maskable[&v=<logo version>]
// Public on purpose: browsers fetch install icons without a session.
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET(request: NextRequest) {
  const params = parsePwaIconParams(request.nextUrl.searchParams)
  if (!params) {
    return NextResponse.json(
      { error: 'Expected app=customer|admin|kitchen|driver, size=192|512, purpose=any|maskable' },
      { status: 400 },
    )
  }
  return pwaIconResponse(params)
}
