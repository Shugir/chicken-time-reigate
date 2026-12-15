import { manifestResponse } from '@/lib/pwa/manifest-server'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET() {
  return manifestResponse('customer')
}
