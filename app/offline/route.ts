import { SITE_NAME } from '@/lib/seo/page-seo'
import { offlineHtml } from '@/lib/pwa/service-worker'

// Self-contained HTML (no layout, no external CSS) because the service worker caches only
// this one response and shows it when a navigation cannot reach the network.
export const dynamic = 'force-dynamic'

export function GET() {
  return new Response(offlineHtml(SITE_NAME), {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-cache',
      'X-Robots-Tag': 'noindex',
    },
  })
}
