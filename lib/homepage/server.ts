import { revalidatePath, revalidateTag, unstable_cache } from 'next/cache'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { boostMenuRow } from '@/lib/pricing/price-booster'
import { loadActiveBooster } from '@/lib/pricing/price-booster-server'
import { pickHomeDeals, type DealChoice, type HomeDeal, type HomeDealCategory } from './deals'
import { DEFAULT_HERO, heroImage, type HeroImage } from './hero'
import { pickHomeProducts, type HomeCard, type HomeCategory, type HomeItem, type ProductChoice } from './products'

export const SITE_IMAGES = 'site-images'
const TAG = 'homepage'
// Used when the saved choice cannot be read. No deals: staff may have switched them off.
const NO_CHOICE: ProductChoice & DealChoice = {
  products_mode: 'auto', products: [], category_ids: [], deals_mode: 'off', deal_ids: [], deal_category_ids: [],
}

export type HomepageSettings = ProductChoice & DealChoice & { hero_image: string | null }
export const SETTINGS_COLUMNS = 'hero_image, products_mode, products, category_ids, deals_mode, deal_ids, deal_category_ids'

export const heroUrl = (path: string) => supabaseAdmin.storage.from(SITE_IMAGES).getPublicUrl(path).data.publicUrl

/** The saved row. Throws when it cannot be read, so a failure is never cached as "nothing chosen". */
export async function readHomepageSettings(): Promise<HomepageSettings> {
  const { data, error } = await supabaseAdmin
    .from('homepage_settings').select(SETTINGS_COLUMNS).eq('id', 1).single()
  if (error) throw new Error(`homepage_settings: ${error.message}`)
  return data as HomepageSettings
}

/** The whole menu, in menu order. Throws when it cannot be read. */
export async function readHomepageMenu(): Promise<{ items: HomeItem[]; categories: HomeCategory[] }> {
  const [items, categories] = await Promise.all([
    supabaseAdmin.from('menu_items').select('id, name, description, price, image_url, category, is_available').order('name'),
    supabaseAdmin.from('categories').select('id, name, slug, is_active').order('sort_order'),
  ])
  const error = items.error ?? categories.error
  if (error) throw new Error(`homepage menu: ${error.message}`)
  return { items: items.data as HomeItem[], categories: categories.data as HomeCategory[] }
}

/** Every bundle, and the categories they are in, in the order of the Deals page. Throws when they cannot be read. */
export async function readHomepageDeals(): Promise<{ deals: HomeDeal[]; dealCategories: HomeDealCategory[] }> {
  const [deals, categories, sections] = await Promise.all([
    supabaseAdmin.from('deals')
      .select('id, name, description, image_url, custom_label, category_id, is_active, available_from, available_until, config')
      .eq('type', 'bundle').order('sort_order').order('name'),
    supabaseAdmin.from('deal_categories').select('id, section_id, name, is_active').order('sort_order'),
    supabaseAdmin.from('deal_sections').select('id, name, is_active').order('sort_order'),
  ])
  const error = deals.error ?? categories.error ?? sections.error
  if (error) throw new Error(`homepage deals: ${error.message}`)
  return {
    deals: deals.data as HomeDeal[],
    dealCategories: sections.data!.flatMap((s) => categories.data!.filter((c) => c.section_id === s.id)
      .map((c) => ({ id: c.id, name: c.name, section: s.name, is_active: c.is_active && s.is_active }))),
  }
}

// Saves refresh these at once. The minute is for changes made straight in the database.
const cached = { revalidate: 60, tags: [TAG] }

const cachedHero = unstable_cache(async () => heroImage((await readHomepageSettings()).hero_image, heroUrl), ['homepage-hero'], cached)

// Only what is stored: whether a deal is on and what a price is today depend on the clock.
const cachedRows = unstable_cache(async () => {
  const [choice, menu, deals, booster] = await Promise.all([
    readHomepageSettings().catch((err) => { console.error('[homepage] choice not read, picking from the menu:', err); return NO_CHOICE }),
    readHomepageMenu(),
    readHomepageDeals().catch((err) => { console.error('[homepage] deals not loaded:', err); return { deals: [], dealCategories: [] } }),
    loadActiveBooster(),
  ])
  return { choice, ...menu, ...deals, booster }
}, ['homepage-rows'], cached)

/** The hero picture; the default one on any failure. */
export const getHomeHero = (): Promise<HeroImage> =>
  cachedHero().catch((err) => { console.error('[homepage] hero not loaded:', err); return DEFAULT_HERO })

export interface HomeRows { deals: HomeCard[]; products: HomeCard[] }

/** Both rows as customers can order them now, at today's prices. Throws when the menu cannot be read. */
export async function loadHomeRows(now = new Date()): Promise<HomeRows> {
  const { choice, items, categories, deals, dealCategories, booster } = await cachedRows()
  return {
    deals: pickHomeDeals(choice, deals, dealCategories, items, booster, now),
    products: pickHomeProducts(choice, items.map((i) => boostMenuRow(i, booster, now)), categories),
  }
}

/** Both rows; empty (the sections are left out) on any failure. */
export const getHomeRows = (): Promise<HomeRows> =>
  loadHomeRows().catch((err) => { console.error('[homepage] rows not loaded:', err); return { deals: [], products: [] } })

/** Call after saving anything the homepage shows. A failed refresh never fails the save. */
export function refreshHomepage(): void {
  try {
    revalidateTag(TAG, { expire: 0 })
    revalidatePath('/')
  } catch (err) {
    console.error('[homepage] refresh failed:', err)
  }
}
