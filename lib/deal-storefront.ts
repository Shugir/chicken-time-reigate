import { FALLBACK_IMG } from '@/lib/menu-items'

/** One deal card as the storefront renders it. */
export interface DealCard {
  id: string
  name: string
  slug: string | null
  description: string | null
  price: number | null
  image_url: string
  sort_order: number
  custom_label: string | null
  /** Recipe of a bundle, used to spell out what the deal includes when description is blank. */
  config?: DealConfig | null
  type?: string
  available_from?: string | null
  available_until?: string | null
}

/** A bundle slot as stored: `config.groups`, or `config.slots` on older rows. */
interface DealSlot {
  label?: string | null
  min_qty?: number | null
  max_qty?: number | null
  qty?: number | null
  item_ids?: string[]
  category?: string
}

export interface DealConfig {
  price?: number
  price_type?: 'fixed' | 'percent'
  discount_percent?: number
  slots?: DealSlot[]
  groups?: DealSlot[]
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
 * The API already filters by visibility, but the page still validates rather
 * than trusting the shape: a section or category left with nothing to show is
 * dropped so the storefront never links to an empty page.
 */
export function normalizeTree(raw: unknown): SectionNode[] {
  const sections = (raw as { sections?: unknown })?.sections
  if (!Array.isArray(sections)) return []

  return sections
    .map((s) => {
      const section = s as SectionNode
      const categories = (Array.isArray(section.categories) ? section.categories : [])
        .map((c) => ({
          ...c,
          image_url: c.image_url || FALLBACK_IMG,
          deals: (Array.isArray(c.deals) ? c.deals : []).map((d) => ({
            ...d,
            image_url: d.image_url || FALLBACK_IMG,
            price: d.price === null || d.price === undefined ? null : Number(d.price),
          })),
        }))
        .filter((c) => c.deals.length > 0)
      return { ...section, image_url: section.image_url || FALLBACK_IMG, categories }
    })
    .filter((s) => s.categories.length > 0)
}

/** £9.49; the design wants 2dp even on round numbers. Null shows a dash, not "nan". */
export const formatPrice = (price: number | null | undefined) =>
  price === null || price === undefined ? '—' : `£${price.toFixed(2)}`

/** "5 x Strips / 1 x Drink" from the free-text description lines, if any. */
export const descriptionLines = (description: string | null | undefined) =>
  (description ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)

/**
 * The item lines under a deal name: the description when the deal has one, and
 * otherwise the bundle recipe from `config.slots` (or the `config.groups` the
 * seed data actually uses), spelled out as "3 x Strips", "1 x Drink".
 */
export function dealLines(deal: Pick<DealCard, 'description' | 'config'>): string[] {
  const written = descriptionLines(deal.description)
  if (written.length > 0) return written

  const slots = deal.config?.slots ?? deal.config?.groups ?? []
  if (!Array.isArray(slots)) return []

  return slots
    .map((slot) => {
      const label = (slot?.label ?? '').trim()
      const qty = slot?.min_qty || slot?.qty || 1
      return label ? `${qty} x ${label}` : ''
    })
    .filter(Boolean)
}

/**
 * Deals matching a search box, keeping the section/category structure so the page
 * can still group them. An empty query returns the tree untouched.
 */
export function filterTree(sections: SectionNode[], query: string): SectionNode[] {
  const q = query.trim().toLowerCase()
  if (!q) return sections

  const matches = (d: DealCard) =>
    [d.name, d.custom_label, d.description]
      .some((field) => (field ?? '').toLowerCase().includes(q))

  return sections
    .map((section) => ({
      ...section,
      categories: section.categories
        .map((category) => ({ ...category, deals: category.deals.filter(matches) }))
        .filter((category) => category.deals.length > 0),
    }))
    .filter((section) => section.categories.length > 0)
}

/** Total deals under a section, for the chip badge. */
export const countDeals = (section: SectionNode) =>
  section.categories.reduce((n, c) => n + c.deals.length, 0)
