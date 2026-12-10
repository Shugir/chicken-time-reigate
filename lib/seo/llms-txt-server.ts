/**
 * Live data for /llms.txt and the visibility audit. Read-only queries; prices
 * go through the same Price Booster the storefront applies.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { getDealTree } from '@/lib/deal-tree-server'
import { boostMenuRow } from '@/lib/pricing/price-booster'
import { loadActiveBooster } from '@/lib/pricing/price-booster-server'
import { resolveBusinessIdentity, type StoreBasics } from '@/lib/marketing-settings-server'
import { splitList, type MarketingSettings } from '@/lib/marketing-settings'
import { getPublicFaqs } from '@/lib/marketing/faqs-server'
import { SITE_NAME } from './page-seo'
import { summariseMenu, type LlmsInput } from './llms-txt'

interface MenuRow {
  id: string
  name: string
  price: number
  description: string | null
  category: string | null
  is_available: boolean
}

/** Available menu rows at live (boosted) prices. Empty on any failure. */
export async function getLiveMenuRows(): Promise<MenuRow[]> {
  try {
    const [{ data, error }, booster] = await Promise.all([
      supabaseAdmin.from('menu_items').select('id, name, price, description, category, is_available'),
      loadActiveBooster(),
    ])
    if (error || !data) return []
    const now = new Date()
    return (data as MenuRow[]).map((r) => boostMenuRow(r, booster, now))
  } catch {
    return []
  }
}

async function getActiveCategories(): Promise<Array<{ slug: string; name: string }>> {
  try {
    const { data, error } = await supabaseAdmin.from('categories').select('slug, name').eq('is_active', true).order('sort_order')
    return error || !data ? [] : (data as Array<{ slug: string; name: string }>)
  } catch {
    return []
  }
}

/** Street address plus the postcode when the address does not already carry it. */
export function fullAddress(settings: MarketingSettings, store: StoreBasics): string | null {
  const street = resolveBusinessIdentity(settings, store).address?.trim()
  if (!street) return null
  const postcode = settings.postal_code?.trim()
  return postcode && !street.toUpperCase().includes(postcode.toUpperCase()) ? `${street}, ${postcode}` : street
}

export async function loadLlmsInput(
  settings: MarketingSettings,
  store: StoreBasics,
  siteUrl: string,
): Promise<{ input: LlmsInput; menuItemCount: number; publishedFaqCount: number }> {
  const [rows, categories, sections, faqs] = await Promise.all([
    getLiveMenuRows(),
    getActiveCategories(),
    getDealTree().catch(() => []),
    getPublicFaqs(settings.faq),
  ])
  const identity = resolveBusinessIdentity(settings, store)
  const deals = sections.flatMap((s) => s.categories.flatMap((c) => c.deals))
    .map((d) => ({ name: String(d.name), price: d.price ?? null }))

  return {
    input: {
      siteUrl,
      name: SITE_NAME,
      summary: settings.business_summary,
      address: fullAddress(settings, store),
      phone: identity.phone,
      email: identity.email,
      hours: identity.hours,
      serviceAreas: splitList(settings.service_areas),
      priceRange: settings.price_range,
      cuisines: settings.serves_cuisine,
      categories: summariseMenu(
        rows.map((r) => ({ category: r.category, price: Number(r.price), available: r.is_available })),
        categories,
      ),
      deals,
      faqs,
    },
    menuItemCount: rows.filter((r) => r.is_available).length,
    publishedFaqCount: faqs.length,
  }
}
