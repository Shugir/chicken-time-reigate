// Server-side validation for admin menu item create (POST) and update (PATCH).
import { PRICED_CATEGORIES } from './order-modifiers'

const OPTION_LISTS: Record<string, string> = {
  spicy_levels: 'Spicy Level',
  extras: 'Extras',
  ...Object.fromEntries(PRICED_CATEGORIES.map((c) => [c.key, c.label])),
}

const STRING_LISTS: Record<string, string> = {
  ingredients: 'Ingredients', removals: 'Removals', additions: 'Additions',
  dietary_flags: 'Dietary flags', allergens: 'Allergens', sold_out_extras: 'Sold-out options',
}

const SELECT_MODES = new Set(['single', 'multi', 'pick'])
// Option groups that have a choice style (matches DEFAULT_SELECT_MODES)
const MODE_KEYS = new Set(['spicy_levels', ...PRICED_CATEGORIES.map((c) => c.key)])
const MAX_OPTIONS = 50
const FREE_KEYS = new Set<string>(PRICED_CATEGORIES.map((c) => c.key))
const MAX_FREE = 20
// Customer options groups a product can switch in or out of deals (see
// lib/deals/deal-customisation-filter.ts). Keys match the customizer layout.
const DEAL_GROUP_KEYS = new Set(['item', 'drinks', 'sides', 'fries', 'dips', 'add_ons', 'other'])

type Result = { ok: true; value: Record<string, unknown> } | { ok: false; error: string }

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

function checkField(key: string, v: unknown): string | null {
  switch (key) {
    case 'name':
      if (typeof v !== 'string' || !v.trim()) return 'Name is required'
      return v.trim().length > 80 ? 'Name must be 80 characters or fewer' : null
    case 'price':
      if (!isNum(v)) return 'Price must be a number'
      if (v <= 0) return 'Price must be more than £0.00'
      return v > 1000 ? 'Price must be £1000.00 or less' : null
    case 'compare_at_price':
      if (v === null) return null
      if (!isNum(v)) return 'Compare-at price must be a number'
      return v > 0 ? null : 'Compare-at price must be more than £0.00'
    case 'category':
      return typeof v === 'string' && v.trim() ? null : 'Category is required'
    case 'description':
      return v === null || typeof v === 'string' ? null : 'Description must be text'
    case 'image_url':
      return v === null || typeof v === 'string' ? null : 'Image URL must be text'
    case 'is_available':
      return typeof v === 'boolean' ? null : 'Availability must be true or false'
    case 'modifier_select_modes': {
      if (!isObj(v)) return 'Choice styles must be an object'
      const badKey = Object.keys(v).find((k) => !MODE_KEYS.has(k))
      if (badKey !== undefined) return `Unknown option group in choice styles: ${badKey}`
      const bad = Object.values(v).find((m) => typeof m !== 'string' || !SELECT_MODES.has(m))
      return bad === undefined ? null : `Unknown choice style: ${String(bad)}`
    }
    case 'modifier_free_counts': {
      if (!isObj(v)) return 'Free counts must be an object'
      const badKey = Object.keys(v).find((k) => !FREE_KEYS.has(k))
      if (badKey !== undefined) return `Unknown option group in free counts: ${badKey}`
      const bad = Object.values(v).find((n) => !Number.isInteger(n) || (n as number) < 0 || (n as number) > MAX_FREE)
      return bad === undefined ? null : `Free count must be a whole number from 0 to ${MAX_FREE}`
    }
    case 'show_in_deals': {
      if (!isObj(v)) return 'In-deal visibility must be an object'
      const badKey = Object.keys(v).find((k) => !DEAL_GROUP_KEYS.has(k))
      if (badKey !== undefined) return `Unknown option group in deal visibility: ${badKey}`
      const bad = Object.values(v).find((on) => typeof on !== 'boolean')
      return bad === undefined ? null : 'In-deal visibility must be true or false'
    }
  }
  if (key in STRING_LISTS) {
    return Array.isArray(v) && v.every((s) => typeof s === 'string') ? null : `${STRING_LISTS[key]} must be a list of text`
  }
  const label = OPTION_LISTS[key]
  if (!Array.isArray(v)) return `${label} must be a list`
  if (v.length > MAX_OPTIONS) return `${label}: at most ${MAX_OPTIONS} options`
  for (const o of v) {
    if (!isObj(o) || typeof o.name !== 'string' || !o.name.trim()) return `${label}: every option needs a name`
    if (!isNum(o.price) || o.price < 0) return `${label}: every option needs a price of £0.00 or more`
    if ((o.description !== undefined && typeof o.description !== 'string') || (o.badge !== undefined && typeof o.badge !== 'string')) {
      return `${label}: option details must be text`
    }
  }
  return null
}

type Option = { name: string; price: number; description?: unknown; badge?: unknown }

/** Stores only what the customizer reads: trimmed name, options rebuilt without stray keys. Runs after checkField. */
function normalize(key: string, v: unknown): unknown {
  if (key === 'name') return (v as string).trim()
  if (key === 'modifier_select_modes') return Object.fromEntries(Object.entries(v as Record<string, string>))
  // 0 means no free units, so it is not stored
  if (key === 'modifier_free_counts') return Object.fromEntries(Object.entries(v as Record<string, number>).filter(([, n]) => n > 0))
  // Only groups the employee actually set are stored; absent means "use the default".
  if (key === 'show_in_deals') return Object.fromEntries(Object.entries(v as Record<string, boolean>))
  if (key in OPTION_LISTS) {
    return (v as Option[]).map(({ name, price, description, badge }) => ({
      name: name.trim(),
      price,
      ...(typeof description === 'string' && { description }),
      ...(typeof badge === 'string' && { badge }),
    }))
  }
  return v
}

const ALLOWED = new Set([
  'name', 'price', 'compare_at_price', 'category', 'description', 'image_url', 'is_available', 'modifier_select_modes', 'modifier_free_counts', 'show_in_deals',
  ...Object.keys(STRING_LISTS), ...Object.keys(OPTION_LISTS),
])

/** Allow-lists and checks a menu item body. `partial` (PATCH) makes name, price and category optional. */
export function validateMenuItemInput(body: unknown, { partial }: { partial: boolean }): Result {
  if (!isObj(body)) return { ok: false, error: 'Invalid body' }
  if (!partial) {
    if (body.name === undefined) return { ok: false, error: 'Name is required' }
    if (body.price === undefined) return { ok: false, error: 'Price is required' }
    if (body.category === undefined) return { ok: false, error: 'Category is required' }
  }
  const value: Record<string, unknown> = {}
  for (const [key, v] of Object.entries(body)) {
    if (!ALLOWED.has(key) || v === undefined) continue
    const error = checkField(key, v)
    if (error) return { ok: false, error }
    value[key] = normalize(key, v)
  }
  return { ok: true, value }
}
