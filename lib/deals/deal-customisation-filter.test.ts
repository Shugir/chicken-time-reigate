import { describe, it, expect } from 'vitest'
import {
  DEFAULT_IN_DEALS,
  GROUP_LABELS,
  IN_DEAL_GROUP_KEYS,
  dealGroupKeys,
  filterOptionsForDeal,
  hasDealCustomisations,
  isOptionGroupVisibleInDeals,
  resolveShowInDeals,
  type DealGroupKey,
} from './deal-customisation-filter'
import { customizerLayout, type LayoutGroup } from '@/lib/customizer-layout'
import type { ModifierConfig } from '@/lib/order-modifiers'

// ── fixtures ────────────────────────────────────────────────────────────────

const priced = (name: string, price = 1) => ({ name, price })

function config(over: Partial<ModifierConfig> = {}): ModifierConfig {
  return {
    spicyLevels: [], spicyMode: 'single', ingredients: [], additions: [], categories: [], freeCounts: {},
    ...over,
  }
}

function cat(key: string, options: { name: string; price: number }[]) {
  return { key: key as never, label: key, options, mode: 'multi' as const, free: 0 }
}

/** A burger's full standalone set: every group populated. */
const FULL: ModifierConfig = config({
  spicyLevels: [priced('Mild', 0), priced('Hot', 0)],
  ingredients: ['Lettuce', 'Pickles'],
  categories: [
    cat('extra_ingredients', [priced('Cheese', 0.5)]),
    cat('drinks_regular', [priced('Cola', 1.5)]),
    cat('sides', [priced('Coleslaw', 2)]),
    cat('fries_regular', [priced('Regular Fries', 2.5)]),
    cat('dips', [priced('Garlic Mayo', 0.5)]),
    cat('add_ons', [priced('Extra Patty', 3)]),
    cat('other_extras', [priced('Sauce Pot', 0.3)]),
  ],
})

// ── the group key space ─────────────────────────────────────────────────────

describe('group keys', () => {
  it('covers exactly the seven Customer options groups', () => {
    expect(IN_DEAL_GROUP_KEYS).toEqual(['item', 'drinks', 'sides', 'fries', 'dips', 'add_ons', 'other'])
    expect(Object.keys(GROUP_LABELS)).toEqual([...IN_DEAL_GROUP_KEYS])
  })
})

// ── smart defaults ─────────────────────────────────────────────────────────

describe('isOptionGroupVisibleInDeals — smart default rule', () => {
  it('defaults 01 Item Customize ON in deals', () => {
    expect(DEFAULT_IN_DEALS.item).toBe(true)
    expect(isOptionGroupVisibleInDeals({ key: 'item' })).toBe(true)
  })

  it.each<DealGroupKey>(['drinks', 'sides', 'fries', 'dips', 'add_ons', 'other'])(
    'defaults %s OFF in deals, because the deal supplies that slot itself',
    (key) => {
      expect(DEFAULT_IN_DEALS[key]).toBe(false)
      expect(isOptionGroupVisibleInDeals({ key })).toBe(false)
    },
  )

  it('treats an undefined or null flag as unset, so the default applies', () => {
    // dips defaults OFF, so a null flag must not turn it on.
    expect(isOptionGroupVisibleInDeals({ key: 'dips', show_in_deals: null })).toBe(false)
    expect(isOptionGroupVisibleInDeals({ key: 'dips', show_in_deals: undefined })).toBe(false)
    // item defaults ON, so a null flag must not turn it off.
    expect(isOptionGroupVisibleInDeals({ key: 'item', show_in_deals: null })).toBe(true)
    expect(isOptionGroupVisibleInDeals({ key: 'item', show_in_deals: undefined })).toBe(true)
  })

  it('honours an explicit override in both directions on every group', () => {
    for (const key of IN_DEAL_GROUP_KEYS) {
      expect(isOptionGroupVisibleInDeals({ key, show_in_deals: true })).toBe(true)
      expect(isOptionGroupVisibleInDeals({ key, show_in_deals: false })).toBe(false)
    }
  })

  it('ignores a non-boolean value rather than coercing it', () => {
    // A corrupt or hand-edited row must fall back to the safe default, not truthiness.
    expect(isOptionGroupVisibleInDeals({ key: 'dips', show_in_deals: 'yes' as never })).toBe(false)
    expect(isOptionGroupVisibleInDeals({ key: 'item', show_in_deals: 0 as never })).toBe(true)
  })
})

describe('resolveShowInDeals — the map the admin switch and the deal page agree on', () => {
  it('returns every group with its effective value', () => {
    expect(resolveShowInDeals(null)).toEqual({
      item: true, drinks: false, sides: false, fries: false, dips: false, add_ons: false, other: false,
    })
  })

  it('overlays only the stored keys', () => {
    expect(resolveShowInDeals({ dips: true }).dips).toBe(true)
    expect(resolveShowInDeals({ drips: true } as never).dips).toBe(false)
  })

  it('ignores unknown keys in the stored object', () => {
    const resolved = resolveShowInDeals({ dips: true, not_a_group: true } as never)
    expect(Object.keys(resolved).sort()).toEqual([...IN_DEAL_GROUP_KEYS].sort())
  })
})

// ── dealGroupKeys ──────────────────────────────────────────────────────────

describe('dealGroupKeys', () => {
  it('is the deal default for a product with no explicit settings', () => {
    expect(dealGroupKeys(null)).toEqual(['item'])
  })

  it('follows overrides', () => {
    expect(dealGroupKeys({ item: false, dips: true }).sort()).toEqual(['dips'])
  })
})

// ── filterOptionsForDeal ───────────────────────────────────────────────────

describe('filterOptionsForDeal', () => {
  const layout = customizerLayout(FULL)
  const keysOf = (groups: LayoutGroup[]) => groups.map((g) => g.key)

  it('keeps only the groups switched on for deals', () => {
    expect(keysOf(filterOptionsForDeal({ groups: layout, showInDeals: null }))).toEqual(['item'])
  })

  it('drops 02–07 by default even though the product has them populated', () => {
    const shown = keysOf(filterOptionsForDeal({ groups: layout, showInDeals: {} }))
    expect(shown).not.toContain('drinks')
    expect(shown).not.toContain('sides')
    expect(shown).not.toContain('fries')
    expect(shown).not.toContain('dips')
    expect(shown).not.toContain('other')
  })

  it('shows a group the employee switched on', () => {
    expect(keysOf(filterOptionsForDeal({ groups: layout, showInDeals: { dips: true } }))).toEqual(['item', 'dips'])
  })

  it('hides 01 when the employee switches it off', () => {
    expect(filterOptionsForDeal({ groups: layout, showInDeals: { item: false } })).toEqual([])
  })

  it('never returns a group with nothing configured, even when switched on', () => {
    const sparse = customizerLayout(config({ spicyLevels: [priced('Mild', 0)] }))
    const out = filterOptionsForDeal({ groups: sparse, showInDeals: { drinks: true, dips: true, item: true } })
    expect(keysOf(out)).toEqual(['item'])
  })

  it('preserves the original order of the groups it keeps', () => {
    const out = filterOptionsForDeal({ groups: layout, showInDeals: { other: true, dips: true } })
    expect(keysOf(out)).toEqual(['item', 'dips', 'other'])
  })

  it('is empty for a product with no customisations at all', () => {
    expect(filterOptionsForDeal({ groups: [], showInDeals: null })).toEqual([])
  })

  it('accepts a raw ModifierConfig as well as a prepared layout', () => {
    const fromConfig = filterOptionsForDeal({ config: FULL, showInDeals: null })
    expect(keysOf(fromConfig)).toEqual(['item'])
  })
})

// ── hasDealCustomisations ──────────────────────────────────────────────────

describe('hasDealCustomisations — drives the Customise button', () => {
  const layout = customizerLayout(FULL)

  it('is true when 01 is populated and on in deals', () => {
    expect(hasDealCustomisations({ groups: layout, showInDeals: null })).toBe(true)
  })

  it('is false once every deal-visible group is switched off', () => {
    expect(hasDealCustomisations({ groups: layout, showInDeals: { item: false } })).toBe(false)
  })

  it('is true again when another group is switched on', () => {
    expect(hasDealCustomisations({ groups: layout, showInDeals: { item: false, dips: true } })).toBe(true)
  })

  it('is false for a product whose only groups are drinks and sides (deal defaults)', () => {
    const drinkOnly = customizerLayout(config({ categories: [cat('drinks_regular', [priced('Cola', 1.5)])] }))
    expect(hasDealCustomisations({ groups: drinkOnly, showInDeals: null })).toBe(false)
  })

  it('is true for drink-only once drinks is switched on', () => {
    const drinkOnly = customizerLayout(config({ categories: [cat('drinks_regular', [priced('Cola', 1.5)])] }))
    expect(hasDealCustomisations({ groups: drinkOnly, showInDeals: { drinks: true } })).toBe(true)
  })

  it('is false for a product with no options whatsoever', () => {
    expect(hasDealCustomisations({ groups: [], showInDeals: null })).toBe(false)
  })
})

// ── standalone is untouched ────────────────────────────────────────────────

describe('standalone /order is unaffected', () => {
  const layout = customizerLayout(FULL)

  it('the full layout still carries every populated group regardless of the flag', () => {
    // This is the exact expression ProductModal/order use; the filter is never applied there.
    expect(layout.map((g) => g.key)).toEqual(['item', 'drinks', 'sides', 'fries', 'dips', 'add_ons', 'other'])
  })

  it('switching everything off for deals leaves the standalone layout identical', () => {
    const allOff = Object.fromEntries(IN_DEAL_GROUP_KEYS.map((k) => [k, false]))
    const dealView = filterOptionsForDeal({ groups: layout, showInDeals: allOff })
    expect(dealView).toEqual([])
    expect(layout.map((g) => g.key)).toEqual(['item', 'drinks', 'sides', 'fries', 'dips', 'add_ons', 'other'])
  })
})

// ── hidden groups and checkout ─────────────────────────────────────────────

describe('a group hidden from deals never contributes options', () => {
  const layout = customizerLayout(FULL)

  it('an option that exists only in a hidden group is not offered by the deal view', () => {
    const dealGroups = filterOptionsForDeal({ groups: layout, showInDeals: null })
    const offered = dealGroups.flatMap((g) => g.sections.flatMap((s) => s.category?.options ?? []))
    expect(offered.some((o) => o.name === 'Garlic Mayo')).toBe(false)
    // ...while an option inside the visible 01 group still is.
    expect(offered.some((o) => o.name === 'Cheese')).toBe(true)
  })
})
