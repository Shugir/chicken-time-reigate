import { buildPromotionsXml } from '@/lib/seo/promotions-feed'
import { loadMerchantFeedInput } from '@/lib/seo/merchant-feed-server'

export const dynamic = 'force-dynamic'

/** Google Merchant Center scheduled fetch: live deals as promotions on their menu items. */
export async function GET() {
  try {
    const { siteUrl, brand, promotions } = await loadMerchantFeedInput()
    // The deal loader answers a database fault with no deals. An empty file would end every promotion.
    if (promotions.length === 0) throw new Error('no promotions to list')
    return new Response(buildPromotionsXml(siteUrl, brand, promotions), {
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600',
      },
    })
  } catch (err) {
    console.error('Promotions feed failed', err)
    return new Response('Feed temporarily unavailable\n', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
    })
  }
}
