/**
 * Live, read-only facts for AI prompts: store_settings, marketing_settings,
 * live deals and available menu items at storefront (Price Booster) prices.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { getDealTree } from '@/lib/deal-tree-server'
import { isDealLive } from '@/lib/deal-engine'
import { boostDeal } from '@/lib/pricing/price-booster'
import { loadActiveBooster } from '@/lib/pricing/price-booster-server'
import { getMarketingSettings, getStoreBasics, resolveBusinessIdentity } from '@/lib/marketing-settings-server'
import { splitList } from '@/lib/marketing-settings'
import { groupHours } from '@/lib/store-status'
import { fullAddress, getLiveMenuRows } from '@/lib/seo/llms-txt-server'
import { SITE_NAME } from '@/lib/seo/page-seo'
import type { MarketingFacts, PricedItem } from './marketing-prompts'

const num = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number(v))

export async function loadMarketingFacts(): Promise<MarketingFacts> {
  const [settings, store, menu, sections] = await Promise.all([
    getMarketingSettings(),
    getStoreBasics(),
    getLiveMenuRows(),
    getDealTree().catch(() => []),
  ])
  const identity = resolveBusinessIdentity(settings, store)
  return {
    name: SITE_NAME,
    summary: settings.business_summary,
    address: fullAddress(settings, store),
    phone: identity.phone,
    hours: groupHours(identity.hours),
    serviceAreas: splitList(settings.service_areas),
    cuisines: settings.serves_cuisine,
    deals: sections.flatMap((s) => s.categories.flatMap((c) => c.deals))
      .map((d) => ({ name: String(d.name), price: num(d.price), description: d.description })),
    menu: menu.filter((r) => r.is_available)
      .map((r) => ({ name: r.name, price: num(r.price), description: r.description, category: r.category })),
  }
}

/** A live deal at its storefront price, or null when it is unknown or not live. */
export async function loadFocusDeal(id: string): Promise<PricedItem | null> {
  const [{ data, error }, booster] = await Promise.all([
    supabaseAdmin.from('deals')
      .select('id, name, description, price, is_active, available_from, available_until')
      .eq('id', id).maybeSingle(),
    loadActiveBooster(),
  ])
  if (error || !data || !data.is_active || !isDealLive(data)) return null
  const d = boostDeal(data, booster, new Date())
  return { name: String(d.name), price: num(d.price), description: d.description }
}

/** An available menu item at its live price, or null. */
export async function loadFocusMenuItem(id: string): Promise<PricedItem | null> {
  const row = (await getLiveMenuRows()).find((r) => String(r.id) === id && r.is_available)
  return row ? { name: row.name, price: num(row.price), description: row.description, category: row.category } : null
}

export interface MenuItemOption { id: string; name: string }

/** Available menu items for the admin picker. Empty on failure. */
export async function getMenuItemOptions(): Promise<MenuItemOption[]> {
  return (await getLiveMenuRows())
    .filter((r) => r.is_available)
    .map((r) => ({ id: String(r.id), name: r.name }))
    .sort((a, b) => a.name.localeCompare(b.name))
}
