import { supabaseAdmin } from '@/lib/supabase-admin'

/** A slug is lowercase words joined by single hyphens: "peri-peri-chicken". */
export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** Deal types that live in the section → category catalogue. */
export const CATALOG_DEAL_TYPES = ['bundle', 'fixed_meal'] as const

export const isCatalogDeal = (type: string) => (CATALOG_DEAL_TYPES as readonly string[]).includes(type)

/**
 * Turns a display name into a slug. Falls back to a timestamp segment when the
 * name has nothing slug-worthy (e.g. "£££"), so a slug is always set.
 */
export function toSlug(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return base || `item-${Date.now()}`
}

/** Null when the value is a usable image URL, else the reason it is not. */
export function validateImageUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return 'an image is required'
  if (!/^https?:\/\//i.test(value.trim()) && !value.trim().startsWith('/')) {
    return 'the image must be an http(s) URL or a site path'
  }
  return null
}

/** Null when the name is a non-empty short string, else the reason it is not. */
export function validateName(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return 'a name is required'
  if (value.trim().length > 80) return 'the name must be 80 characters or fewer'
  return null
}

/**
 * Counts what a delete would take with it, so a route can warn before removing
 * a parent. Reads the two child tables in one round trip each.
 */
export async function sectionChildCounts(sectionId: string) {
  const [{ count: categories }, { count: deals }] = await Promise.all([
    supabaseAdmin
      .from('deal_categories')
      .select('id', { count: 'exact', head: true })
      .eq('section_id', sectionId),
    supabaseAdmin
      .from('deals')
      .select('id', { count: 'exact', head: true })
      .eq('section_id', sectionId),
  ])
  return { categories: categories ?? 0, deals: deals ?? 0 }
}

export async function categoryChildCounts(categoryId: string) {
  const { count } = await supabaseAdmin
    .from('deals')
    .select('id', { count: 'exact', head: true })
    .eq('category_id', categoryId)
  return { deals: count ?? 0 }
}
