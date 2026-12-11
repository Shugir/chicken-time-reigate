import { buildMerchantFeedXml } from '@/lib/seo/merchant-feed'
import { loadMerchantFeedInput } from '@/lib/seo/merchant-feed-server'

export const dynamic = 'force-dynamic'

/** Google Merchant Center scheduled fetch: live products and deals at storefront prices. */
export async function GET() {
  try {
    const xml = buildMerchantFeedXml(await loadMerchantFeedInput())
    return new Response(xml, {
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600',
      },
    })
  } catch (err) {
    // A 5xx makes Merchant Center keep the last good fetch instead of emptying the catalogue.
    console.error('Merchant feed failed', err)
    return new Response('Feed temporarily unavailable\n', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
    })
  }
}
