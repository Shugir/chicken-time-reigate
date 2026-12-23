/**
 * Live rows for the Google Merchant Center feeds at storefront prices (Price Booster
 * included): menu items as products and deals as promotions. A deal that cannot be a
 * promotion stays a product, so it is not lost from Google. Read-only.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { getDealTree } from '@/lib/deal-tree-server'
import { loadActiveBooster } from '@/lib/pricing/price-booster-server'
import { FALLBACK_IMG } from '@/lib/menu-items'
import { getMarketingSettings } from '@/lib/marketing-settings-server'
import { getSiteUrl } from './site-config'
import { SITE_NAME } from './page-seo'
import { buildFeedSummary, dealFeedSources, menuFeedSources, type FeedInput, type FeedSource, type MenuFeedRow } from './merchant-feed'
import { buildPromotions, type Promotion } from './promotions-feed'

async function getMenuFeedRows(): Promise<MenuFeedRow[]> {
  const { data, error } = await supabaseAdmin
    .from('menu_items')
    .select('id, name, description, price, image_url, category, is_available')
    .order('category')
    .order('name')
  if (error) throw new Error(`menu_items: ${error.message}`)
  return (data ?? []) as MenuFeedRow[]
}

async function getActiveCategories(): Promise<Array<{ slug: string; name: string }>> {
  const { data, error } = await supabaseAdmin.from('categories').select('slug, name').eq('is_active', true).order('sort_order')
  if (error) throw new Error(`categories: ${error.message}`)
  return (data ?? []) as Array<{ slug: string; name: string }>
}

/** Live menu items at storefront prices, with the category names in storefront order. */
export async function loadMenuSources(now = new Date()): Promise<{ items: FeedSource[]; categoryNames: string[] }> {
  const [rows, categories, booster] = await Promise.all([getMenuFeedRows(), getActiveCategories(), loadActiveBooster()])
  return { items: menuFeedSources(rows, categories, booster, now), categoryNames: categories.map((c) => c.name) }
}

/** Throws on a read failure, so the route answers 503 rather than an empty feed. */
export async function loadMerchantFeedInput(): Promise<FeedInput & { promotions: Promotion[] }> {
  const now = new Date()
  const [{ items }, sections, settings] = await Promise.all([
    loadMenuSources(now),
    getDealTree().catch(() => []),
    getMarketingSettings(),
  ])
  const base = {
    siteUrl: getSiteUrl(),
    brand: SITE_NAME,
    summary: settings.business_summary,
    // Deals without a photo are shown with a stock image; it is not the product.
    placeholderImages: [FALLBACK_IMG],
  }
  const productIds = new Set(buildFeedSummary({ ...base, sources: items }).products.map((p) => p.id))
  const promotions = buildPromotions({ items, productIds, sections, now })
  const promoted = new Set(promotions.map((p) => p.dealId))
  return {
    ...base,
    sources: [...items, ...dealFeedSources(sections).filter((d) => !promoted.has(d.id))],
    promotions,
  }
}
