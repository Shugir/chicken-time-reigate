/**
 * Live rows for the Google Merchant Center feed: published menu items and live
 * deals at storefront prices (Price Booster included). Read-only.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { getDealTree } from '@/lib/deal-tree-server'
import { loadActiveBooster } from '@/lib/pricing/price-booster-server'
import { FALLBACK_IMG } from '@/lib/menu-items'
import { getMarketingSettings } from '@/lib/marketing-settings-server'
import { getSiteUrl } from './site-config'
import { SITE_NAME } from './page-seo'
import { dealFeedSources, menuFeedSources, type FeedInput, type MenuFeedRow } from './merchant-feed'

async function getMenuFeedRows(): Promise<MenuFeedRow[]> {
  const { data, error } = await supabaseAdmin
    .from('menu_items')
    .select('id, name, description, price, image_url, category, is_available')
    .order('category')
  if (error) throw new Error(`menu_items: ${error.message}`)
  return (data ?? []) as MenuFeedRow[]
}

async function getActiveCategories(): Promise<Array<{ slug: string; name: string }>> {
  const { data, error } = await supabaseAdmin.from('categories').select('slug, name').eq('is_active', true)
  if (error) throw new Error(`categories: ${error.message}`)
  return (data ?? []) as Array<{ slug: string; name: string }>
}

/** Throws on a read failure, so the route answers 503 rather than an empty feed. */
export async function loadMerchantFeedInput(): Promise<FeedInput> {
  const [rows, categories, booster, sections, settings] = await Promise.all([
    getMenuFeedRows(),
    getActiveCategories(),
    loadActiveBooster(),
    getDealTree().catch(() => []),
    getMarketingSettings(),
  ])
  return {
    siteUrl: getSiteUrl(),
    brand: SITE_NAME,
    summary: settings.business_summary,
    sources: [...menuFeedSources(rows, categories, booster, new Date()), ...dealFeedSources(sections)],
    // Deals without a photo are shown with a stock image; it is not the product.
    placeholderImages: [FALLBACK_IMG],
  }
}
