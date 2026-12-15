import { brandIconResponse } from '@/lib/brand-icon-server'

// Browsers and crawlers request /favicon.ico directly: serve the same live brand icon.
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET() {
  return brandIconResponse(null)
}
