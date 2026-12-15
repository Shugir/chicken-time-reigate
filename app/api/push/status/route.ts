import { NextResponse } from 'next/server'
import { isWebPushConfigured, vapidPublicKey } from '@/lib/pwa/web-push'

export const dynamic = 'force-dynamic'

/** Public: whether alerts can be offered, and the VAPID public key to subscribe with. */
export function GET() {
  return NextResponse.json(
    { configured: isWebPushConfigured(), publicKey: vapidPublicKey() },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
