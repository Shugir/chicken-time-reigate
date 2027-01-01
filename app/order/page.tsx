import type { Metadata } from 'next'
import OrderPageClient from '@/components/Menu/OrderPageClient'
import { JsonLd } from '@/components/seo/JsonLd'
import { buildMenuSchema } from '@/lib/seo/jsonld'
import { loadSeoContext, pageMetadata } from '@/lib/seo/page-seo'
import { loadMenuSources } from '@/lib/seo/merchant-feed-server'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const context = await loadSeoContext()
  return pageMetadata(
    {
      path: '/order',
      title: 'Order Fried Chicken Online',
      description:
        'Browse the full New Chicken Time menu: fried chicken, burgers, wings, wraps, sides and drinks. Order online for delivery or collection.',
      image: context.settings.default_og_image_url,
    },
    context,
  )
}

/**
 * Menu schema from the same rows as the Google product feed: items in active categories only,
 * at storefront prices. Items in a hidden category stay in the admin but are not published.
 */
export default async function OrderPage() {
  const [context, { items }] = await Promise.all([
    loadSeoContext(),
    // Structured data is an extra: customers must still get the menu when it cannot be built.
    loadMenuSources().catch((err) => {
      console.error('[order] menu structured data not built:', err)
      return { items: [] }
    }),
  ])

  const menu = buildMenuSchema({
    siteUrl: context.siteUrl,
    name: 'New Chicken Time Menu',
    items: items.map((i) => ({ ...i, price: i.price ?? 0 })),
  })

  return (
    <>
      <JsonLd data={menu} />
      <OrderPageClient />
    </>
  )
}
