import type { Metadata } from 'next'
import { Suspense } from 'react'
import { DealsCartShell } from '@/components/Deals/DealsCartShell'
import { DealBrowser } from '@/components/Deals/DealBrowser'
import { getDealTree } from '@/lib/deal-tree-server'
import { JsonLd } from '@/components/seo/JsonLd'
import { buildOfferCatalog } from '@/lib/seo/jsonld'
import { loadSeoContext, pageMetadata } from '@/lib/seo/page-seo'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const context = await loadSeoContext()
  return pageMetadata(
    {
      path: '/deals',
      title: 'Deals & Bundles in Reigate',
      description:
        'Save on fried chicken, burgers and sides with the current Chicken Time Reigate deals. Bundles, family feasts and BOGO offers, delivered hot.',
      image: context.settings.default_og_image_url,
    },
    context,
  )
}

/**
 * Every section's deals on one page, stacked in pure black edge to edge and
 * jumped between by the section strip. Cards link to /order/deal/[id], so the
 * picker and cart are unchanged.
 */
export default async function DealsPage() {
  const [sections, context] = await Promise.all([getDealTree(), loadSeoContext()])

  // One Offer per live deal, so search engines see the same catalogue a
  // customer does. Only fixed-price bundles carry a price.
  const offers = buildOfferCatalog({
    siteUrl: context.siteUrl,
    deals: sections.flatMap((section) =>
      section.categories.flatMap((category) =>
        category.deals.map((deal) => ({
          name: deal.name,
          price: deal.price == null ? null : Number(deal.price),
          description: deal.description ?? null,
          url: `/order/deal/${deal.id}`,
          image: deal.image_url ?? null,
        })),
      ),
    ),
  })

  return (
    <DealsCartShell>
      <JsonLd data={offers} />
      <div className="min-h-screen bg-[#171515]">
        <h1 className="sr-only">Deals</h1>
        <div className="mx-auto max-w-[1440px] overflow-x-clip px-3 py-5 sm:px-6 sm:py-6">
          <Suspense fallback={<div className="h-11 animate-pulse rounded-lg bg-zinc-800" aria-hidden="true" />}>
            <DealBrowser sections={sections} />
          </Suspense>
        </div>
      </div>
    </DealsCartShell>
  )
}
