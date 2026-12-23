import { NextRequest, NextResponse } from 'next/server'
import { syncGoogleMenu } from '@/lib/seo/google-food-menu-server'

export const dynamic = 'force-dynamic'

/** Daily catch-up (vercel.json): by-day price boosts, and any push that failed on save. */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  try {
    return NextResponse.json(await syncGoogleMenu())
  } catch (err) {
    console.error('Google menu sync failed', err)
    return NextResponse.json({ error: 'Google menu sync failed' }, { status: 502 })
  }
}
