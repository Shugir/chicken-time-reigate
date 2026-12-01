// Which of a product's "Customer options" groups a customer may customise *inside a
// deal*.
//
// A deal already supplies its own drink, side and fries slots, so showing the product's
// standalone versions again inside the box is noise — and, worse, a way to charge for a
// second drink the deal did not mean to offer. Item-level choices (heat, what's in it,
// extra ingredients) are genuinely about the product, so they belong in deals by
// default.
//
// This module is used ONLY by the deal page and the admin switch. The standalone /order
// customiser keeps using `customizerLayout(config)` directly and is unaffected.
//
// Pure, so every branch is testable without a browser or a database.

import { customizerLayout, type LayoutGroup } from '@/lib/customizer-layout'
import type { ModifierConfig } from '@/lib/order-modifiers'

/**
 * The seven Customer options groups, keyed the same way `customizerLayout` keys them,
 * so a stored flag maps onto a rendered group with no translation table.
 */
export type DealGroupKey = 'item' | 'drinks' | 'sides' | 'fries' | 'dips' | 'add_ons' | 'other'

export const IN_DEAL_GROUP_KEYS: readonly DealGroupKey[] = [
  'item', 'drinks', 'sides', 'fries', 'dips', 'add_ons', 'other',
]

/** The admin's numbering (`01`–`07`) and headings, for the toggle labels. */
export const GROUP_LABELS: Record<DealGroupKey, string> = {
  item: 'Item Customize',
  drinks: 'Drinks',
  sides: 'Sides',
  fries: 'Fries',
  dips: 'Dips',
  add_ons: 'Add-ons',
  other: 'Other Extras',
}

/**
 * The Smart Default Rule for a product nobody has configured:
 * `01 Item Customize` is about the product itself, so it is ON; `02`–`07` duplicate
 * what the deal already provides, so they are OFF.
 */
export const DEFAULT_IN_DEALS: Record<DealGroupKey, boolean> = {
  item: true,
  drinks: false,
  sides: false,
  fries: false,
  dips: false,
  add_ons: false,
  other: false,
}

/** The stored `show_in_deals` object: only the groups an employee has actually set. */
export type ShowInDealsMap = Partial<Record<DealGroupKey, boolean>> | null | undefined

export function isDealGroupKey(key: string): key is DealGroupKey {
  return (IN_DEAL_GROUP_KEYS as readonly string[]).includes(key)
}

/**
 * The effective setting for one group. Only a real boolean is honoured: a null, a
 * missing key, or a corrupt value falls back to the default rather than to truthiness.
 */
export function isOptionGroupVisibleInDeals(group: { key: string; show_in_deals?: unknown }): boolean {
  const key = group.key
  if (!isDealGroupKey(key)) return false
  return typeof group.show_in_deals === 'boolean' ? group.show_in_deals : DEFAULT_IN_DEALS[key]
}

/** Every group with its effective value — what the admin switches display. */
export function resolveShowInDeals(stored: ShowInDealsMap): Record<DealGroupKey, boolean> {
  const out = { ...DEFAULT_IN_DEALS }
  if (!stored) return out
  for (const key of IN_DEAL_GROUP_KEYS) {
    const value = stored[key]
    if (typeof value === 'boolean') out[key] = value
  }
  return out
}

/** The groups a deal may show, in layout order. */
export function dealGroupKeys(stored: ShowInDealsMap): DealGroupKey[] {
  const resolved = resolveShowInDeals(stored)
  return IN_DEAL_GROUP_KEYS.filter((key) => resolved[key])
}

export interface DealProductInput {
  /** A prepared layout (the deal page already builds one per item). */
  groups?: LayoutGroup[]
  /** Or the raw config, which is laid out here. */
  config?: ModifierConfig
  showInDeals: ShowInDealsMap
}

function toGroups(input: DealProductInput): LayoutGroup[] {
  if (input.groups) return input.groups
  return input.config ? customizerLayout(input.config) : []
}

/**
 * The groups to render in a deal: switched on for deals AND actually configured.
 * An empty group is never returned — a switch left ON on a group with nothing in it
 * must not open an empty section.
 */
export function filterOptionsForDeal(input: DealProductInput): LayoutGroup[] {
  const resolved = resolveShowInDeals(input.showInDeals)
  return toGroups(input).filter(
    (group) => isDealGroupKey(group.key) && resolved[group.key] && group.sections.length > 0,
  )
}

/**
 * Whether the deal slot card should offer a `Customise` button at all. False means the
 * button is hidden, so a customer can never tap into an empty pop-up.
 */
export function hasDealCustomisations(input: DealProductInput): boolean {
  return filterOptionsForDeal(input).length > 0
}
