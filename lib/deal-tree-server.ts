import { supabaseAdmin } from '@/lib/supabase-admin'
import { isDealLive } from '@/lib/deal-engine'
import { isCatalogDeal } from '@/lib/deal-catalog'
import { normalizeTree } from '@/lib/deal-storefront'
import { boostDeal } from '@/lib/pricing/price-booster'
import { loadActiveBooster } from '@/lib/pricing/price-booster-server'

/**
 * The same query `/api/deals/active?tree=1` runs, called straight from the server
 * components. The storefront pages render on the server, so going out over HTTP to
 * its own API would add a round trip and need the site URL.
 */
export async function getDealTree() {
  const [sectionsRes, categoriesRes, dealsRes, booster] = await Promise.all([
    supabaseAdmin.from('deal_sections').select('id, name, slug, image_url, sort_order').eq('is_active', true).order('sort_order'),
    supabaseAdmin.from('deal_categories').select('id, section_id, name, slug, image_url, sort_order').eq('is_active', true).order('sort_order'),
    supabaseAdmin
      .from('deals')
      .select('id, type, name, slug, description, price, image_url, sort_order, custom_label, section_id, category_id, is_active, available_from, available_until, config')
      .eq('is_active', true)
      .order('sort_order'),
    loadActiveBooster(),
  ])

  if (sectionsRes.error || categoriesRes.error || dealsRes.error) return []

  const liveDeals = (dealsRes.data ?? []).filter(
    (d) => isCatalogDeal(d.type) && d.category_id && isDealLive(d),
  ).map((d) => boostDeal(d, booster, new Date()))

  const tree = (sectionsRes.data ?? []).map((section) => ({
    ...section,
    categories: (categoriesRes.data ?? [])
      .filter((c) => c.section_id === section.id)
      .map((category) => ({
        ...category,
        deals: liveDeals.filter((d) => d.category_id === category.id),
      })),
  }))

  return normalizeTree({ sections: tree })
}
