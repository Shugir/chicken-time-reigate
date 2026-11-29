import type { Metadata } from 'next'
import DealDetailClient from '@/components/Deals/DealDetailClient'
import { JsonLd } from '@/components/seo/JsonLd'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { getDealTree } from '@/lib/deal-tree-server'
import { buildDealOffer } from '@/lib/seo/jsonld'
import { loadSeoContext, pageMetadata, RESTAURANT_ID, SITE_NAME } from '@/lib/seo/page-seo'

export const dynamic = 'force-dynamic'

interface DealRow {
  id:          string
  name:        string
  description: string | null
  price:       number | null
  image_url:   string | null
  is_active:   boolean
  category_id: string | null
}

/**
 * Reads one deal straight from the database.
 *
 * The page itself now has a server half: metadata and Offer structured data
 * have to exist in the initial HTML, and a client component cannot export
 * generateMetadata. The interactive builder stays entirely client-side.
 */
async function getDeal(dealId: string): Promise<DealRow | null> {
  // A malformed uuid makes Postgres throw rather than return zero rows.
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(dealId)) {
    return null
  }

  const { data, error } = await supabaseAdmin
    .from('deals')
    .select('id, name, description, price, image_url, is_active, category_id')
    .eq('id', dealId)
    .maybeSingle()

  if (error || !data) return null
  const deal = data as DealRow
  if (!deal.is_active || !deal.category_id) return null
  return deal
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ dealId: string }>
}): Promise<Metadata> {
  const { dealId } = await params
  const [deal, context] = await Promise.all([getDeal(dealId), loadSeoContext()])

  if (!deal) {
    return pageMetadata(
      {
        path: `/order/deal/${dealId}`,
        title: 'Deal unavailable',
        description: 'This deal is no longer available. Browse the current deals at Chicken Time Reigate.',
      },
      context,
    )
  }

  const price = deal.price != null ? ` from £${Number(deal.price).toFixed(2)}` : ''
  const description = deal.description?.trim()
    || `${deal.name}${price} at ${SITE_NAME}. Order online for delivery or collection in Reigate.`

  return pageMetadata(
    {
      path: `/order/deal/${dealId}`,
      title: deal.name,
      description,
      image: deal.image_url,
    },
    context,
  )
}

/** True when the deal exists and its section and category are both live. */
async function isPublished(dealId: string): Promise<boolean> {
  const sections = await getDealTree()
  return sections.some((section) =>
    section.categories.some((category) =>
      category.deals.some((deal) => deal.id === dealId),
    ),
  )
}

export default async function DealPage({ params }: { params: Promise<{ dealId: string }> }) {
  const { dealId } = await params
  const [deal, context] = await Promise.all([getDeal(dealId), loadSeoContext()])

  // An unpublished deal still renders: the client redirects to /order exactly as
  // before. Only the structured data is withheld, so a retired deal is never
  // advertised to a crawler.
  const published = deal ? await isPublished(dealId) : false

  const offer = published && deal
    ? buildDealOffer({
        siteUrl: context.siteUrl,
        name: deal.name,
        description: deal.description,
        price: deal.price == null ? null : Number(deal.price),
        url: `/order/deal/${deal.id}`,
        image: deal.image_url,
        restaurantId: RESTAURANT_ID(context.siteUrl),
      })
    : null

  return (
    <>
      <JsonLd data={offer} />
      <DealDetailClient />
    </>
  )
}
