import { NextResponse } from 'next/server'
import { getMarketingSettings } from '@/lib/marketing-settings-server'
import { toPublicMarketing, EMPTY_PUBLIC_MARKETING } from '@/lib/marketing/public'

export const dynamic = 'force-dynamic'

const CACHE = { 'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300' }

/** Public storefront slice of marketing settings. Never 500s: any failure returns the empty shape. */
export async function GET() {
  try {
    return NextResponse.json(toPublicMarketing(await getMarketingSettings()), { headers: CACHE })
  } catch {
    return NextResponse.json(EMPTY_PUBLIC_MARKETING, { headers: CACHE })
  }
}
