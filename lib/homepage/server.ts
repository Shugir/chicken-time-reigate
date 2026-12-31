import { revalidatePath, revalidateTag, unstable_cache } from 'next/cache'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { boostMenuRow } from '@/lib/pricing/price-booster'
import { loadActiveBooster } from '@/lib/pricing/price-booster-server'
import { DEFAULT_HERO, heroImage, type HeroImage } from './hero'
import { pickHomeProducts, type HomeCard, type HomeCategory, type HomeItem, type ProductChoice } from './products'

export const SITE_IMAGES = 'site-images'
const TAG = 'homepage'
const NO_CHOICE: ProductChoice = { products_mode: 'auto', products: [], category_ids: [] }

export type HomepageSettings = ProductChoice & { hero_image: string | null }

export const heroUrl = (path: string) => supabaseAdmin.storage.from(SITE_IMAGES).getPublicUrl(path).data.publicUrl

/** The saved row. Throws when it cannot be read, so a failure is never cached as "nothing chosen". */
export async function readHomepageSettings(): Promise<HomepageSettings> {
  const { data, error } = await supabaseAdmin
    .from('homepage_settings').select('hero_image, products_mode, products, category_ids').eq('id', 1).single()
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

// A minute at most: saves below refresh it at once, but a By Days price boost starts by the clock.
const cached = { revalidate: 60, tags: [TAG] }

const cachedHero = unstable_cache(async () => heroImage((await readHomepageSettings()).hero_image, heroUrl), ['homepage-hero'], cached)

const cachedProducts = unstable_cache(async () => {
  const [choice, menu, booster] = await Promise.all([
    readHomepageSettings().catch((err) => { console.error('[homepage] choice not read, picking from the menu:', err); return NO_CHOICE }),
    readHomepageMenu(),
    loadActiveBooster(),
  ])
  const now = new Date()
  // The price customers pay today, as on the menu.
  return pickHomeProducts(choice, menu.items.map((i) => boostMenuRow(i, booster, now)), menu.categories)
}, ['homepage-products'], cached)

/** The hero picture; the default one on any failure. */
export const getHomeHero = (): Promise<HeroImage> =>
  cachedHero().catch((err) => { console.error('[homepage] hero not loaded:', err); return DEFAULT_HERO })

/** The products row; empty (the section is left out) when the menu cannot be read. */
export const getHomeProducts = (): Promise<HomeCard[]> =>
  cachedProducts().catch((err) => { console.error('[homepage] products not loaded:', err); return [] })

/** Call after saving anything the homepage shows. A failed refresh never fails the save. */
export function refreshHomepage(): void {
  try {
    revalidateTag(TAG, { expire: 0 })
    revalidatePath('/')
  } catch (err) {
    console.error('[homepage] refresh failed:', err)
  }
}
