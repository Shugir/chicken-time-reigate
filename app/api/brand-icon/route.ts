import { NextRequest } from 'next/server'
import { brandIconResponse } from '@/lib/brand-icon-server'

// Public: browsers fetch the favicon without a session. Reads only the saved logo.
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET(request: NextRequest) {
  return brandIconResponse(request.nextUrl.searchParams.get('v'))
}
