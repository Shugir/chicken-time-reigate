// Which deals the homepage row shows. Pure: shared by the page, the admin and tests.

import { inSlot, isDealLive, type BundleConfig } from '@/lib/deal-engine'
import { dealPriceLabel, type DealGroup } from '@/lib/deal-page'
import { dealLines, type DealConfig } from '@/lib/deal-storefront'
import { boostDeal, type PriceBooster } from '@/lib/pricing/price-booster'
import { isUuidList, MAX_CARDS, takeTurns, type HomeCard, type HomeItem } from './products'

export const DEAL_MODES = ['off', 'auto', 'deals', 'categories'] as const
export type DealMode = (typeof DEAL_MODES)[number]

export interface DealChoice { deals_mode: DealMode; deal_ids: string[]; deal_category_ids: string[] }

/** A bundle: the only kind of deal with a price and a page of its own to order it from. */
export interface HomeDeal {
  id: string
  name: string
  description: string | null
  image_url: string | null
  custom_label: string | null
  category_id: string | null
  is_active: boolean
  available_from: string | null
  available_until: string | null
  config: Omit<BundleConfig, 'groups'> & { groups: DealGroup[] }
}
/** `is_active`: both the category and the section it is in are switched on. */
export interface HomeDealCategory { id: string; name: string; section: string; is_active: boolean }

type MenuItem = Pick<HomeItem, 'id' | 'category' | 'is_available'>

/** Why customers cannot order this deal now, or null. */
export function dealHiddenReason(deal: HomeDeal | undefined, categories: HomeDealCategory[], items: MenuItem[], now: Date): string | null {
  if (!deal) return 'Deleted'
  if (!deal.is_active) return 'Switched off'
  // The same check as checkout, which refuses a deal outside its dates.
  if (!isDealLive(deal, now)) return deal.available_from && now < new Date(deal.available_from) ? 'Not started yet' : 'Ended'
  if (!categories.some((c) => c.is_active && c.id === deal.category_id)) return 'Not shown on the Deals page'
  // The deal page cannot be completed when a required choice has nothing left to pick.
  const stuck = !deal.config.groups?.length || deal.config.groups.some((g) => g.min_qty > 0 && !items.some(
    (i) => i.is_available && inSlot({ item_ids: g.item_ids ?? [], category: g.category }, { id: i.id, category: i.category ?? '' })))
  return stuck ? 'Its items are sold out' : null
}

/** "£12.99" or "20% off", as the deal's own page shows it and checkout charges it. */
export const dealPrice = (deal: HomeDeal, booster: PriceBooster | null, now: Date) => dealPriceLabel(boostDeal(deal, booster, now).config)

/** `deals` and `categories` in the order of the Deals page. Empty when the row is off or nothing in it can be ordered. */
export function pickHomeDeals(
  choice: DealChoice, deals: HomeDeal[], categories: HomeDealCategory[], items: MenuItem[], booster: PriceBooster | null, now: Date,
): HomeCard[] {
  if (choice.deals_mode === 'off') return []
  const live = deals.filter((d) => !dealHiddenReason(d, categories, items, now))
  const picked = choice.deals_mode === 'deals'
    ? choice.deal_ids.flatMap((id) => live.filter((d) => d.id === id))
    : takeTurns(categories
      .filter((c) => choice.deals_mode === 'auto' || choice.deal_category_ids.includes(c.id))
      .map((c) => live.filter((d) => d.category_id === c.id)))
  return picked.slice(0, MAX_CARDS).map((d) => ({
    id: d.id, name: d.name, description: dealLines({ description: d.description, config: d.config as DealConfig }).join(' · '),
    price: dealPrice(d, booster, now), image: d.image_url || null, badge: d.custom_label || null, href: `/order/deal/${d.id}`,
  }))
}

/** Checks what the admin page sends. */
export function validateDealChoice(body: Record<string, unknown>): { ok: true; value: DealChoice } | { ok: false; error: string } {
  const { deals_mode: mode, deal_ids: ids, deal_category_ids: cats } = body
  if (!DEAL_MODES.includes(mode as DealMode)) return { ok: false, error: 'Choose how to fill the deals row.' }
  if (!isUuidList(ids) || !isUuidList(cats)) return { ok: false, error: 'Invalid selection.' }
  const deal_ids = [...new Set(ids)]
  const deal_category_ids = [...new Set(cats)]
  if (deal_ids.length > MAX_CARDS) return { ok: false, error: `Choose up to ${MAX_CARDS} deals.` }
  if (mode === 'deals' && deal_ids.length === 0) return { ok: false, error: 'Choose at least one deal.' }
  if (mode === 'categories' && deal_category_ids.length === 0) return { ok: false, error: 'Choose at least one deal category.' }
  return { ok: true, value: { deals_mode: mode as DealMode, deal_ids, deal_category_ids } }
}
