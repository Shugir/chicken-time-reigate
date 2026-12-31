import { NextResponse } from 'next/server'
import { loadHomeRows } from '@/lib/homepage/server'

export const dynamic = 'force-dynamic'

/** Public: the homepage's deals and products as they are this minute, for a page that was built earlier. */
export async function GET() {
  try {
    return NextResponse.json(await loadHomeRows(), { headers: { 'Cache-Control': 'no-store' } })
  } catch (err) {
    console.error('[homepage] rows not loaded:', err)
    return NextResponse.json({ error: 'Unavailable' }, { status: 500 })
  }
}
