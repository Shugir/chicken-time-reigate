import type { Metadata } from 'next'
import OrderPageClient from '@/components/Menu/OrderPageClient'
import { JsonLd } from '@/components/seo/JsonLd'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { buildMenuSchema } from '@/lib/seo/jsonld'
import { loadSeoContext, pageMetadata } from '@/lib/seo/page-seo'
import { boostMenuRow } from '@/lib/pricing/price-booster'
import { loadActiveBooster } from '@/lib/pricing/price-booster-server'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const context = await loadSeoContext()
  return pageMetadata(
    {
      path: '/order',
      title: 'Order Fried Chicken Online',
      description:
        'Browse the full Chicken Time Reigate menu: fried chicken, burgers, wings, wraps, sides and drinks. Order online for delivery or collection.',
      image: context.settings.default_og_image_url,
    },
    context,
  )
}

interface MenuRow {
  id:          string
  name:        string
  price:       number
  description: string | null
  category:    string | null
  is_available: boolean
}

/** Menu schema built from live menu_items, so it tracks the kitchen's own data. */
export default async function OrderPage() {
  // The SEO context and the menu query are independent, so issue them together rather
  // than paying one Supabase round trip after another.
  const [context, { data }, booster] = await Promise.all([
    loadSeoContext(),
    supabaseAdmin
      .from('menu_items')
      .select('id, name, price, description, category, is_available')
      .order('category'),
    loadActiveBooster(),
  ])
  const now = new Date()

  const menu = buildMenuSchema({
    siteUrl: context.siteUrl,
    name: 'Chicken Time Reigate Menu',
    items: ((data ?? []) as MenuRow[]).map((r) => boostMenuRow(r, booster, now)).map((row) => ({
      name: row.name,
      price: Number(row.price),
      description: row.description,
      category: row.category,
      available: row.is_available,
    })),
  })

  return (
    <>
      <JsonLd data={menu} />
      <OrderPageClient />
    </>
  )
}
