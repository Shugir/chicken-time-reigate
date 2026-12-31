// Which menu items the homepage row shows. Pure: shared by the page, the admin and tests.

export const PRODUCT_MODES = ['auto', 'products', 'categories'] as const
export type ProductMode = (typeof PRODUCT_MODES)[number]
export const BADGES = ['HOT', 'POPULAR'] as const
export type Badge = (typeof BADGES)[number]

export interface ChosenProduct { id: string; badge: Badge | null }
export interface ProductChoice { products_mode: ProductMode; products: ChosenProduct[]; category_ids: string[] }

/** Most cards the row shows, however much is chosen. */
export const MAX_CARDS = 12

export interface HomeItem {
  id: string
  name: string
  description: string | null
  price: number | string
  image_url: string | null
  category: string | null
  is_available: boolean
}
export interface HomeCategory { id: string; name: string; slug: string; is_active: boolean }
/** `price`: pounds, or for a deal the words its page uses ("£12.99", "20% off"). */
export interface HomeCard { id: string; name: string; description: string; price: number | string; image: string | null; badge: string | null; href: string }

const inCategory = (item: Pick<HomeItem, 'category'>, c: HomeCategory) => (item.category ?? '').toLowerCase() === c.slug

/** Why customers cannot order this item now, or null. The menu only lists items in a category that is on. */
export function hiddenReason(item: Pick<HomeItem, 'category' | 'is_available'> | undefined, categories: HomeCategory[]): string | null {
  if (!item) return 'Removed from the menu'
  if (!item.is_available) return 'Sold out'
  if (!categories.some((c) => c.is_active && inCategory(item, c))) return 'Not shown on the menu'
  return null
}

/** One from each group in turn, so a long first category does not fill the row. */
export function takeTurns<T>(groups: T[][]): T[] {
  const longest = Math.max(0, ...groups.map((g) => g.length))
  return Array.from({ length: longest }, (_, i) => groups.flatMap((g) => g.slice(i, i + 1))).flat()
}

/** `items` and `categories` in menu order. Empty only when nothing on the menu can be ordered. */
export function pickHomeProducts(choice: ProductChoice, items: HomeItem[], categories: HomeCategory[]): HomeCard[] {
  const orderable = items.filter((i) => !hiddenReason(i, categories))
  const card = (i: HomeItem, badge: Badge | null = null): HomeCard => ({
    id: i.id, name: i.name, description: i.description ?? '', price: Number(i.price),
    image: i.image_url || null, badge, href: `/order/customize/${i.id}`,
  })
  const fromCategories = (wanted: HomeCategory[], from: HomeItem[]) =>
    takeTurns(wanted.map((c) => from.filter((i) => inCategory(i, c)))).map((i) => card(i))

  let cards: HomeCard[] = []
  if (choice.products_mode === 'products') {
    cards = choice.products.flatMap((p) => {
      const item = orderable.find((i) => i.id === p.id)
      return item ? [card(item, p.badge)] : []
    })
  } else if (choice.products_mode === 'categories') {
    cards = fromCategories(categories.filter((c) => choice.category_ids.includes(c.id)), orderable)
  }
  // Nothing chosen, or none of it can be ordered now: pick from the menu, with photos if any have one.
  if (cards.length === 0) cards = fromCategories(categories, orderable.filter((i) => i.image_url))
  if (cards.length === 0) cards = fromCategories(categories, orderable)
  return cards.slice(0, MAX_CARDS)
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
export const isUuidList = (v: unknown): v is string[] => Array.isArray(v) && v.length <= 100 && v.every((x) => typeof x === 'string' && UUID.test(x))

/** Checks what the admin page sends. */
export function validateProductChoice(body: Record<string, unknown>): { ok: true; value: ProductChoice } | { ok: false; error: string } {
  const mode = body.products_mode
  if (!PRODUCT_MODES.includes(mode as ProductMode)) return { ok: false, error: 'Choose how to fill the products row.' }

  if (!Array.isArray(body.products) || !Array.isArray(body.category_ids)) return { ok: false, error: 'Invalid selection.' }
  const products: ChosenProduct[] = []
  for (const p of body.products as ({ id?: unknown; badge?: unknown } | null)[]) {
    if (typeof p?.id !== 'string' || !UUID.test(p.id)) return { ok: false, error: 'Invalid product.' }
    const badge = p.badge ?? null
    if (badge !== null && !BADGES.includes(badge as Badge)) return { ok: false, error: 'Invalid badge.' }
    if (!products.some((x) => x.id === p.id)) products.push({ id: p.id, badge: badge as Badge | null })
  }
  if (!isUuidList(body.category_ids)) return { ok: false, error: 'Invalid category.' }
  const category_ids = [...new Set(body.category_ids)]

  if (products.length > MAX_CARDS) return { ok: false, error: `Choose up to ${MAX_CARDS} products.` }
  if (mode === 'products' && products.length === 0) return { ok: false, error: 'Choose at least one product.' }
  if (mode === 'categories' && category_ids.length === 0) return { ok: false, error: 'Choose at least one category.' }
  return { ok: true, value: { products_mode: mode as ProductMode, products, category_ids: category_ids as string[] } }
}
