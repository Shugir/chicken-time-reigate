import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { isDealLive } from '@/lib/deal-engine'
import { isCatalogDeal } from '@/lib/deal-catalog'
import { boostDeal } from '@/lib/pricing/price-booster'
import { loadActiveBooster } from '@/lib/pricing/price-booster-server'

export const dynamic = 'force-dynamic'

export interface DealCard {
  id: string
  name: string
  slug: string | null
  description: string | null
  price: number | null
  image_url: string
  sort_order: number
  custom_label: string | null
}

export interface CategoryNode {
  id: string
  name: string
  slug: string
  image_url: string
  sort_order: number
  deals: DealCard[]
}

export interface SectionNode {
  id: string
  name: string
  slug: string
  image_url: string
  sort_order: number
  categories: CategoryNode[]
}

/**
 * Two shapes on one endpoint:
 *
 *   GET /api/deals/active          flat array of live deals (the storefront list)
 *   GET /api/deals/active?tree=1   { sections: [...] } catalogue tree
 *
 * Only catalogue deals (bundle / fixed_meal) appear in the tree; bogo and
 * order_discount stay in the flat list because they are checkout rules.
 *
 * Tree visibility cascades: an inactive section drops its categories, and an
 * inactive category drops its deals even when the deal itself is active. A
 * section or category left with no visible deals is dropped rather than
 * rendering an empty card.
 */
export async function GET(request: Request) {
  const booster = await loadActiveBooster()
  const now = new Date()
  if (new URL(request.url).searchParams.get('tree') !== '1') {
    const { data, error } = await supabaseAdmin
      .from('deals')
      .select('id, type, name, config, is_active, available_from, available_until, custom_label, image_url')
      .eq('is_active', true)
      .order('created_at', { ascending: false })

    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json((data ?? []).filter((d) => isDealLive(d)).map((d) => boostDeal(d, booster, now)))
  }

  const [sectionsRes, categoriesRes, dealsRes] = await Promise.all([
    supabaseAdmin.from('deal_sections').select('id, name, slug, image_url, sort_order').eq('is_active', true).order('sort_order'),
    supabaseAdmin.from('deal_categories').select('id, section_id, name, slug, image_url, sort_order').eq('is_active', true).order('sort_order'),
    supabaseAdmin
      .from('deals')
      .select('id, type, name, slug, description, price, image_url, sort_order, custom_label, section_id, category_id, is_active, available_from, available_until, config')
      .eq('is_active', true)
      .order('sort_order'),
  ])

  const failed = sectionsRes.error || categoriesRes.error || dealsRes.error
  if (failed) return NextResponse.json({ error: failed.message }, { status: 500 })

  const liveDeals = (dealsRes.data ?? []).filter(
    (d) => isCatalogDeal(d.type) && d.category_id && isDealLive(d as { is_active: boolean; available_from?: string | null; available_until?: string | null }),
  ).map((d) => boostDeal(d, booster, now))

  const tree: SectionNode[] = (sectionsRes.data ?? []).map((section) => {
    const categories: CategoryNode[] = (categoriesRes.data ?? [])
      .filter((c) => c.section_id === section.id)
      .map((category) => ({
        id: category.id,
        name: category.name,
        slug: category.slug,
        image_url: category.image_url,
        sort_order: category.sort_order,
        deals: liveDeals
          .filter((d) => d.category_id === category.id)
          .map((d) => ({
            id: d.id,
            name: d.name,
            slug: d.slug,
            description: d.description,
            price: d.price === null ? null : Number(d.price),
            image_url: d.image_url as string,
            sort_order: d.sort_order,
            custom_label: d.custom_label,
            config: d.config,
          })),
      }))
      .filter((c) => c.deals.length > 0)

    return {
      id: section.id,
      name: section.name,
      slug: section.slug,
      image_url: section.image_url,
      sort_order: section.sort_order,
      categories,
    }
  }).filter((s) => s.categories.length > 0)

  return NextResponse.json({ sections: tree })
}
