import { SERVICE_WORKER_SOURCE } from '@/lib/pwa/service-worker'

// Served by a route (not public/) so the worker always revalidates: a stale sw.js would
// pin every installed app to old behaviour.
export const dynamic = 'force-dynamic'

export function GET() {
  return new Response(SERVICE_WORKER_SOURCE, {
    headers: {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      'Service-Worker-Allowed': '/',
    },
  })
}
