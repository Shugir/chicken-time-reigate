import { NextResponse, type NextRequest } from 'next/server'
import { parsePwaScreenshotParams } from '@/lib/pwa/apps'
import { pwaScreenshotResponse } from '@/lib/pwa/icon-server'

// GET /api/pwa-screenshot?app=customer|admin|kitchen|driver&form=wide|narrow[&v=<logo version>]
// Public on purpose: the install dialog fetches manifest screenshots without a session.
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET(request: NextRequest) {
  const params = parsePwaScreenshotParams(request.nextUrl.searchParams)
  if (!params) {
    return NextResponse.json({ error: 'Expected app=customer|admin|kitchen|driver, form=wide|narrow' }, { status: 400 })
  }
  return pwaScreenshotResponse(params)
}
