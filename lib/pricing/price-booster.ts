// Price Booster: a temporary, reversible markup over the menu's base prices.
//
// Base prices in menu_items / deals are never written. Every server path that hands
// prices to the storefront or to checkout runs its rows through boostMenuRow /
// boostDeal, so the price a customer sees and the price Stripe charges come from the
// same function. Orders snapshot the boosted unit price, so receipts stay right after
// the booster is switched off.

import { PRICED_CATEGORIES } from '@/lib/order-modifiers'

export const BOOSTER_MODES = ['all', 'days', 'category', 'products'] as const
export type BoosterMode = (typeof BOOSTER_MODES)[number]
export type AdjustmentType = 'percent' | 'fixed'

export const MODE_LABELS: Record<BoosterMode, string> = {
  all: 'All Products',
  days: 'By Days',
  category: 'By Category',
  products: 'By Selected Products',
}

/** Typo guards: a 500% or £50 boost cannot be saved. Mirrored by a DB check. */
export const MAX_PERCENT = 50
export const MAX_FIXED = 5

/** 1 = Monday … 7 = Sunday (ISO weekday). */
export const DAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const

export interface ProductBoost {
  id: string
  /** Only read when the booster has per_product on. */
  adjustment_type?: AdjustmentType
  amount?: number
}

export interface PriceBooster {
  mode: BoosterMode
  enabled: boolean
  adjustment_type: AdjustmentType
  amount: number
  include_options: boolean
  include_deals: boolean
  days: number[]
  categories: string[]
  products: ProductBoost[]
  per_product: boolean
}

interface Adjustment { type: AdjustmentType; amount: number }

const UK_WEEKDAY = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', weekday: 'short' })

/** ISO weekday (1 = Mon) in UK local time, so GMT/BST changes never shift the day. */
export function ukWeekday(now: Date): number {
  return DAY_LABELS.indexOf(UK_WEEKDAY.format(now) as (typeof DAY_LABELS)[number]) + 1
}

const normCategory = (s: string | null | undefined) => (s ?? '').trim().toLowerCase()

/** On and, for By Days, today (UK) is one of its days. */
export function isBoostActiveNow(b: PriceBooster | null | undefined, now: Date): b is PriceBooster {
  if (!b?.enabled) return false
  return b.mode !== 'days' || b.days.includes(ukWeekday(now))
}

/**
 * The boosted price, in whole pence. Free things stay free: a fixed boost turning a
 * £0 dip into £0.50 would be a surprise, not a price rise. Never negative.
 */
export function applyAdjustment(price: number, adj: Adjustment): number {
  const pence = Math.round(Number(price) * 100)
  if (!Number.isFinite(pence) || pence <= 0) return Math.max(0, pence || 0) / 100
  const boosted = adj.type === 'percent'
    ? Math.round((pence * (100 + adj.amount)) / 100)
    : pence + Math.round(adj.amount * 100)
  return Math.max(0, boosted) / 100
}

/**
 * The boost one menu item gets, ignoring the day check (callers decide "now").
 * Null when the booster does not touch this item.
 */
export function adjustmentForItem(b: PriceBooster, item: { id: string; category?: string | null }): Adjustment | null {
  const shared: Adjustment = { type: b.adjustment_type, amount: b.amount }
  switch (b.mode) {
    case 'all':
    case 'days':
      return shared
    case 'category': {
      const wanted = new Set(b.categories.map(normCategory))
      return wanted.has(normCategory(item.category)) ? shared : null
    }
    case 'products': {
      const hit = b.products.find((p) => p.id === item.id)
      if (!hit) return null
      return b.per_product && hit.adjustment_type && hit.amount !== undefined
        ? { type: hit.adjustment_type, amount: hit.amount }
        : shared
    }
  }
}

const OPTION_KEYS = [...PRICED_CATEGORIES.map((c) => c.key), 'extras', 'spicy_levels'] as const

type Priced = { price: number | string }
const boostList = <T extends Priced>(list: T[] | null | undefined, adj: Adjustment) =>
  Array.isArray(list) ? list.map((o) => ({ ...o, price: applyAdjustment(Number(o.price), adj) })) : list

type BoostableRow = { id: string; price: number | string; category?: string | null; compare_at_price?: number | string | null }

/**
 * A menu row with the booster applied, or the row untouched when no boost is live for
 * it now. Works on any row shape (API, checkout, quote) since it only rewrites the
 * price fields it finds.
 */
export function boostMenuRow<T extends BoostableRow>(row: T, b: PriceBooster | null | undefined, now: Date): T {
  if (!isBoostActiveNow(b, now)) return row
  const adj = adjustmentForItem(b, row)
  if (!adj) return row

  const out: Record<string, unknown> = { ...row, price: applyAdjustment(Number(row.price), adj) }
  // Keep the "was" price above the new price so a saving never reads backwards
  if (row.compare_at_price != null) out.compare_at_price = applyAdjustment(Number(row.compare_at_price), adj)

  if (b.include_options) {
    const r = row as Record<string, unknown>
    for (const key of OPTION_KEYS) {
      if (Array.isArray(r[key])) out[key] = boostList(r[key] as Priced[], adj)
    }
    // Legacy rows keep add-ons under custom_options
    const custom = r.custom_options as { add_ons?: Priced[] } | null | undefined
    if (custom && Array.isArray(custom.add_ons)) out.custom_options = { ...custom, add_ons: boostList(custom.add_ons, adj) }
  }
  return out as T
}

type BoostableDeal = { price?: number | string | null; config?: unknown }

/**
 * A deal with its fixed price boosted, when the booster covers deals. Percent-off deals
 * have no price of their own: they follow the (already boosted) item prices.
 */
export function boostDeal<T extends BoostableDeal>(deal: T, b: PriceBooster | null | undefined, now: Date): T {
  if (!isBoostActiveNow(b, now) || !b.include_deals || (b.mode !== 'all' && b.mode !== 'days')) return deal
  const adj: Adjustment = { type: b.adjustment_type, amount: b.amount }
  const out: Record<string, unknown> = { ...deal }
  if (deal.price !== null && deal.price !== undefined && deal.price !== '') out.price = applyAdjustment(Number(deal.price), adj)
  const config = deal.config as { price?: unknown; price_type?: string } | null | undefined
  if (config && typeof config === 'object' && config.price_type !== 'percent' && Number.isFinite(Number(config.price)) && config.price !== null) {
    out.config = { ...config, price: applyAdjustment(Number(config.price), adj) }
  }
  return out as T
}

// ── Display ──────────────────────────────────────────────────────────────────

const trim = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0$/, ''))
export const formatAdjustment = (type: AdjustmentType, amount: number) =>
  type === 'percent' ? `+${trim(amount)}%` : `+£${amount.toFixed(2)}`

export const dayList = (days: number[]) =>
  [...days].sort((a, b) => a - b).map((d) => DAY_LABELS[d - 1]).filter(Boolean).join(', ')

/** "By Days (+£0.50 on Fri, Sat, Sun • Active today)" — the admin header's wording. */
export function describeBooster(b: PriceBooster, now: Date): string {
  const adj = formatAdjustment(b.adjustment_type, b.amount)
  switch (b.mode) {
    case 'all':
      return `${MODE_LABELS.all} (${adj}${b.include_deals ? ', deals included' : ''})`
    case 'days': {
      const state = isBoostActiveNow(b, now) ? 'Active today' : 'Scheduled, inactive today'
      return `${MODE_LABELS.days} (${adj} on ${dayList(b.days)} • ${state})`
    }
    case 'category': {
      const names = b.categories.length <= 3 ? b.categories.join(', ') : `${b.categories.length} categories`
      return `${MODE_LABELS.category} (${adj} on ${names})`
    }
    case 'products': {
      const n = b.products.length
      const what = `${n} product${n === 1 ? '' : 's'}`
      return `${MODE_LABELS.products} (${b.per_product ? 'custom boosts' : adj} on ${what})`
    }
  }
}

/** Items the booster would raise on a day it runs: the confirmation's "across N items". */
export function affectedItems<T extends { id: string; category?: string | null }>(b: PriceBooster, items: T[]): T[] {
  return items.filter((i) => adjustmentForItem(b, i) !== null)
}

// ── Validation (API boundary) ────────────────────────────────────────────────

const isAdjType = (v: unknown): v is AdjustmentType => v === 'percent' || v === 'fixed'
const round2 = (n: number) => Math.round(n * 100) / 100

/** Null when fine, else the reason. Amount 0 is allowed while the booster is off. */
export function amountError(type: AdjustmentType, amount: unknown, enabling: boolean): string | null {
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0) return 'Enter a boost amount of 0 or more.'
  const max = type === 'percent' ? MAX_PERCENT : MAX_FIXED
  if (amount > max) return type === 'percent' ? `Percentage boosts are capped at ${MAX_PERCENT}%.` : `Fixed boosts are capped at £${MAX_FIXED.toFixed(2)}.`
  if (enabling && amount <= 0) return 'Enter a boost amount above 0 before turning this on.'
  return null
}

export type BoosterInput = Omit<PriceBooster, 'mode'>

/** Checks and normalises a PUT body for one mode. */
export function validateBoosterInput(mode: BoosterMode, body: unknown): { ok: true; value: BoosterInput } | { ok: false; error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, error: 'Invalid body' }
  const b = body as Record<string, unknown>
  const enabled = b.enabled === true
  if (!isAdjType(b.adjustment_type)) return { ok: false, error: 'Choose Percentage or Fixed amount.' }
  const amountErr = amountError(b.adjustment_type, b.amount, enabled)
  if (amountErr) return { ok: false, error: amountErr }

  const days = Array.isArray(b.days) ? [...new Set(b.days)] : []
  if (!days.every((d) => Number.isInteger(d) && (d as number) >= 1 && (d as number) <= 7)) return { ok: false, error: 'Invalid day.' }

  const categories = Array.isArray(b.categories) ? [...new Set(b.categories)] : []
  if (categories.length > 50 || !categories.every((c) => typeof c === 'string' && c.trim() && c.length <= 100)) {
    return { ok: false, error: 'Invalid category.' }
  }

  const perProduct = b.per_product === true
  const rawProducts = Array.isArray(b.products) ? b.products : []
  if (rawProducts.length > 300) return { ok: false, error: 'Too many products selected.' }
  const products: ProductBoost[] = []
  const seen = new Set<string>()
  for (const p of rawProducts) {
    const id = (p as { id?: unknown })?.id
    if (typeof id !== 'string' || !id || id.length > 64) return { ok: false, error: 'Invalid product.' }
    if (seen.has(id)) continue
    seen.add(id)
    const pt = (p as { adjustment_type?: unknown }).adjustment_type
    const pa = (p as { amount?: unknown }).amount
    if (perProduct) {
      if (!isAdjType(pt)) return { ok: false, error: 'Choose % or £ for every selected product.' }
      const err = amountError(pt, pa, enabled)
      if (err) return { ok: false, error: err }
      products.push({ id, adjustment_type: pt, amount: round2(pa as number) })
    } else {
      products.push({ id })
    }
  }

  if (enabled) {
    if (mode === 'days' && days.length === 0) return { ok: false, error: 'Pick at least one day.' }
    if (mode === 'category' && categories.length === 0) return { ok: false, error: 'Pick at least one category.' }
    if (mode === 'products' && products.length === 0) return { ok: false, error: 'Pick at least one product.' }
  }

  return {
    ok: true,
    value: {
      enabled,
      adjustment_type: b.adjustment_type,
      amount: round2(b.amount as number),
      include_options: b.include_options === true,
      include_deals: (mode === 'all' || mode === 'days') && b.include_deals === true,
      days: (days as number[]).sort((x, y) => x - y),
      categories: (categories as string[]).map((c) => c.trim()),
      products,
      per_product: perProduct,
    },
  }
}

/** A DB row (numeric comes back as a string) as a PriceBooster. */
export function rowToBooster(row: Record<string, unknown>): PriceBooster {
  return {
    mode: row.mode as BoosterMode,
    enabled: row.enabled === true,
    adjustment_type: row.adjustment_type === 'fixed' ? 'fixed' : 'percent',
    amount: Number(row.amount) || 0,
    include_options: row.include_options === true,
    include_deals: row.include_deals === true,
    days: Array.isArray(row.days) ? (row.days as number[]).map(Number) : [],
    categories: Array.isArray(row.categories) ? (row.categories as string[]) : [],
    products: Array.isArray(row.products) ? (row.products as ProductBoost[]) : [],
    per_product: row.per_product === true,
  }
}
